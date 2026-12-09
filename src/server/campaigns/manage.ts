import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { AuthError } from "@/connectors/meta/client";
import { applyMetaChange, duplicateMetaEntity } from "@/connectors/meta/write";
import { applyGoogleChange, duplicateGoogleCampaign } from "@/connectors/google/write";
import type { EntityChange, EntityLevel } from "@/lib/campaigns/types";
import { checkBudgetChange, isValidMoney } from "./guards";
import { isDemoConnectionId } from "@/server/demo/guard";
import { simulateChange, simulateDuplicate } from "@/server/demo/simulate";

type Platform = "META" | "GOOGLE";
export interface ChangeArgs {
  orgId: string;
  /** null = automation. Automations are held to stricter budget rules. */
  userId: string | null;
  platform: Platform;
  level: EntityLevel;
  externalId: string;
  change: EntityChange;
  confirmedLargeIncrease?: boolean;
  /** Automations only: the rule's own maximum daily budget. */
  ruleMaxBudgetCap?: number | null;
}
export interface ChangeResult {
  ok: boolean;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  error?: string;
  needsConfirmation?: { reason: string };
}
export interface EntityRef {
  platform: Platform;
  level: EntityLevel;
  externalId: string;
}

/** Turns any thrown platform error into plain English. */
export function friendlyError(e: unknown): string {
  if (e instanceof AuthError) return "The connection to this ad platform has expired. Please reconnect it in Settings and try again.";
  const msg = e instanceof Error ? e.message : "";
  if (e instanceof Error && /Unsupported/i.test(e.name)) return msg.slice(0, 200);
  if (/rate|too many|throttl/i.test(msg)) return "The ad platform is busy right now. Please try again in a few minutes.";
  return "The ad platform did not accept that change. Nothing was changed. Please try again.";
}

/** Sanitised message for audit details; never contains tokens. */
function sanitize(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/(access_token|token|bearer|authorization)[=:\s]+[\w.\-~+/]+/gi, "$1=[hidden]").slice(0, 300);
}

interface Resolved {
  localId: string;
  connectionId: string;
  adAccountExternalId: string;
  loginCustomerId?: string;
  currentBudget: number | null;
  name: string;
}

async function resolve(a: { orgId: string; platform: Platform; level: EntityLevel; externalId: string }): Promise<Resolved | null> {
  if (a.level === "CAMPAIGN") {
    const c = await db.campaign.findFirst({
      where: { externalId: a.externalId, platform: a.platform, adAccount: { orgId: a.orgId } },
      include: { adAccount: true },
    });
    if (!c) return null;
    return {
      localId: c.id,
      connectionId: c.adAccount.connectionId,
      adAccountExternalId: c.adAccount.externalId,
      loginCustomerId: c.adAccount.parentMccId ?? undefined,
      currentBudget: c.budget ? Number(c.budget) : null,
      name: c.name,
    };
  }
  const s = await db.adSet.findFirst({
    where: { externalId: a.externalId, campaign: { platform: a.platform, adAccount: { orgId: a.orgId } } },
    include: { campaign: { include: { adAccount: true } } },
  });
  if (!s) return null;
  const acc = s.campaign.adAccount;
  return {
    localId: s.id,
    connectionId: acc.connectionId,
    adAccountExternalId: acc.externalId,
    loginCustomerId: acc.parentMccId ?? undefined,
    currentBudget: s.budget ? Number(s.budget) : null,
    name: s.name,
  };
}

class GuardStop extends Error {}

/** Live budget in rupees from connector 'before' values. Meta values are minor units (rupees*100). */
function liveBudget(platform: Platform, change: EntityChange, before: Record<string, unknown>): number | null {
  const raw = platform === "META" ? (change.dailyBudget !== undefined ? before.daily_budget : before.lifetime_budget) : before.dailyBudget;
  const n = raw == null ? NaN : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return platform === "META" ? n / 100 : n;
}

function validate(change: EntityChange): string | null {
  const set = Object.values(change).filter((v) => v !== undefined);
  if (set.length === 0) return "Nothing to change.";
  if (change.status && change.status !== "ACTIVE" && change.status !== "PAUSED") return "Status must be on or paused.";
  for (const k of ["dailyBudget", "lifetimeBudget", "bidAmount"] as const) {
    if (change[k] !== undefined && !isValidMoney(change[k])) return "Enter an amount in rupees, like 1500 or 1500.50.";
  }
  if (change.targetRoas !== undefined && !(change.targetRoas > 0 && change.targetRoas <= 100)) {
    return "Target ROAS should be a number between 0.1 and 100.";
  }
  return null;
}

export async function changeEntity(args: ChangeArgs): Promise<ChangeResult> {
  const bad = validate(args.change);
  if (bad) return { ok: false, error: bad };
  const target = await resolve(args);
  if (!target) return { ok: false, error: "We could not find that campaign in your workspace. Try syncing and refresh the page." };

  const newBudget = args.change.dailyBudget ?? args.change.lifetimeBudget;
  // Money guard runs against the LIVE platform value (read inside the connector just before the write).
  const st: { blocked: ChangeResult | null } = { blocked: null };
  const guard = (before: Record<string, unknown>) => {
    if (newBudget === undefined) return;
    const live = liveBudget(args.platform, args.change, before);
    if (live === null) {
      st.blocked = { ok: false, error: "We could not read the current budget from the ad platform, so nothing was changed. Please try again." };
      throw new GuardStop();
    }
    const d = checkBudgetChange({
      before: live,
      after: newBudget,
      confirmedLargeIncrease: args.confirmedLargeIncrease,
      automated: args.userId === null,
      ruleMaxBudgetCap: args.ruleMaxBudgetCap,
    });
    if (!d.ok) {
      st.blocked = "needsConfirmation" in d ? { ok: false, needsConfirmation: d.needsConfirmation } : { ok: false, error: d.error };
      throw new GuardStop();
    }
  };
  if (newBudget !== undefined) {
    // Cheap early checks on the local value (hard cap, invalid money) before any platform call.
    const d = checkBudgetChange({ before: null, after: newBudget, automated: false });
    if (!d.ok && "error" in d) return { ok: false, error: d.error };
  }

  if (await isDemoConnectionId(target.connectionId)) {
    // Demo mode: update local rows only; no ad platform is ever called.
    return simulateChange({
      orgId: args.orgId, userId: args.userId, platform: args.platform, level: args.level, localId: target.localId, externalId: args.externalId,
      currentBudget: target.currentBudget, change: args.change, confirmedLargeIncrease: args.confirmedLargeIncrease, ruleMaxBudgetCap: args.ruleMaxBudgetCap,
    });
  }
  const prefix = `${args.platform.toLowerCase()}.${args.level.toLowerCase()}`;
  const localFail = () => console.error("[manage] platform change applied but local row update failed");
  try {
    const r =
      args.platform === "META"
        ? await applyMetaChange(target.connectionId, args.level, args.externalId, args.change, guard)
        : await applyGoogleChange(target.connectionId, target.adAccountExternalId, target.loginCustomerId, args.level, args.externalId, args.change, guard);

    if (args.level === "CAMPAIGN") {
      const data: Prisma.CampaignUpdateInput = {};
      if (args.change.status) data.status = args.change.status;
      if (newBudget !== undefined) data.budget = newBudget;
      if (args.change.targetRoas !== undefined) data.targetRoas = args.change.targetRoas;
      await db.campaign.update({ where: { id: target.localId }, data }).catch(() => localFail());
    } else {
      const data: Prisma.AdSetUpdateInput = {};
      if (args.change.status) data.status = args.change.status;
      if (newBudget !== undefined) data.budget = newBudget;
      if (args.change.bidAmount !== undefined) data.bidAmount = args.change.bidAmount;
      await db.adSet.update({ where: { id: target.localId }, data }).catch(() => localFail());
    }
    await logAudit({
      orgId: args.orgId,
      userId: args.userId,
      action: `${prefix}.update`,
      entity: args.level,
      entityId: args.externalId,
      before: r.before as Prisma.InputJsonValue,
      after: { ...r.after, change: args.change } as unknown as Prisma.InputJsonValue,
    });
    return { ok: true, before: r.before, after: r.after };
  } catch (e) {
    if (st.blocked) return st.blocked;
    await logAudit({
      orgId: args.orgId,
      userId: args.userId,
      action: `${prefix}.update_failed`,
      entity: args.level,
      entityId: args.externalId,
      after: { change: args.change, error: sanitize(e) } as unknown as Prisma.InputJsonValue,
    });
    return { ok: false, error: friendlyError(e) };
  }
}

type DupResult = { externalId: string; ok: boolean; newId?: string; error?: string };

export async function duplicateEntities(orgId: string, items: EntityRef[], userId: string): Promise<{ results: DupResult[] }> {
  const results: DupResult[] = [];
  for (const it of items) {
    const t = await resolve({ orgId, ...it });
    if (!t) {
      results.push({ externalId: it.externalId, ok: false, error: "We could not find that campaign." });
      continue;
    }
    const prefix = `${it.platform.toLowerCase()}.${it.level.toLowerCase()}`;
    if (await isDemoConnectionId(t.connectionId)) {
      const newId = await simulateDuplicate({ orgId, userId, platform: it.platform, level: it.level, localId: t.localId, externalId: it.externalId });
      results.push(newId ? { externalId: it.externalId, ok: true, newId } : { externalId: it.externalId, ok: false, error: "We could not find that campaign." });
      continue;
    }
    try {
      // Copies are always created PAUSED so no spend starts without a deliberate switch-on.
      const newName = `${t.name} (copy)`;
      let newId: string | null = null;
      if (it.platform === "META") {
        newId = (await duplicateMetaEntity(t.connectionId, it.level, it.externalId, { newName, paused: true })).newId;
      } else if (it.level === "CAMPAIGN") {
        newId = (await duplicateGoogleCampaign(t.connectionId, t.adAccountExternalId, t.loginCustomerId, it.externalId, { newName })).newId;
      }
      if (!newId) {
        results.push({ externalId: it.externalId, ok: false, error: "Google ad groups cannot be duplicated here yet. Duplicate the whole campaign instead." });
        continue;
      }
      await logAudit({ orgId, userId, action: `${prefix}.duplicate`, entity: it.level, entityId: it.externalId, after: { newId, paused: true } });
      results.push({ externalId: it.externalId, ok: true, newId });
    } catch (e) {
      await logAudit({ orgId, userId, action: `${prefix}.duplicate_failed`, entity: it.level, entityId: it.externalId, after: { error: sanitize(e) } });
      results.push({ externalId: it.externalId, ok: false, error: friendlyError(e) });
    }
  }
  return { results };
}

export async function bulkSetStatus(
  orgId: string,
  items: EntityRef[],
  status: "ACTIVE" | "PAUSED",
  userId: string,
): Promise<{ results: { externalId: string; ok: boolean; error?: string }[] }> {
  const results: { externalId: string; ok: boolean; error?: string }[] = [];
  for (const it of items) {
    const r = await changeEntity({ orgId, userId, ...it, change: { status } });
    results.push({ externalId: it.externalId, ok: r.ok, error: r.error });
  }
  return { results };
}
