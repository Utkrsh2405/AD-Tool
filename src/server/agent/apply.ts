/**
 * Apply / dismiss a recommendation. Nothing here touches an ad platform directly:
 *  - campaign pause / budget changes become a RuleRun waiting in Rules for approval, then run through executeRun ->
 *    changeEntity (budget guards, 50% rule, daily cap, demo simulation, audit log);
 *  - product exclusions go through the stoploss product path (applyProductRuns: cap + never-exclude list);
 *  - creative / frequency suggestions only record that you handled them.
 * If the workspace has switched approval off (Admin only) the same guarded code runs straight away.
 */
import type { AutomationRule, Prisma, Role } from "@prisma/client";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { executeRun, hardBudgetCap } from "@/server/rules/evaluate";
import { ensureSystemSet } from "@/server/product-stoploss/core";
import { getPrefs } from "./prefs";
import type { CardChange } from "./types";

export type ApplyOutcome =
  | { ok: true; state: "WAITING_APPROVAL" | "APPLIED" | "ACKNOWLEDGED"; message: string; ruleRunId?: string }
  | { ok: false; error: string };

interface Ctx { orgId: string; userId: string; role: Role }
interface Ref { type: "CAMPAIGN" | "PRODUCT"; platform?: "META" | "GOOGLE"; externalId: string; name: string; change: CardChange; title?: string }

const MANAGED = {
  PAUSE: { key: "agent:bleed:pause", name: "Bleed Agent: pause campaign", actionType: "PAUSE" as const },
  BUDGET: { key: "agent:bleed:budget", name: "Bleed Agent: change daily budget", actionType: "SET_BUDGET" as const },
  PRODUCT: { key: "agent:bleed:product", name: "Bleed Agent: stop advertising product", actionType: "NOTIFY_ONLY" as const },
};

/** One disabled, approval-required rule per action type, used only as the container for the agent's approval items. */
async function managedRule(orgId: string, which: keyof typeof MANAGED): Promise<AutomationRule> {
  const m = MANAGED[which];
  const found = await db.automationRule.findFirst({ where: { orgId, managedKey: m.key } });
  if (found) return found;
  const isProduct = which === "PRODUCT";
  const cap = isProduct ? (await ensureSystemSet(orgId)).capPct : null;
  return db.automationRule.create({
    data: {
      orgId, name: m.name, isEnabled: false, requireApproval: true, platform: null, managedKey: m.key,
      entityType: isProduct ? "PRODUCT" : "CAMPAIGN",
      scope: (isProduct ? { level: "PRODUCT", agent: true } : { level: "CAMPAIGN", agent: true }) as Prisma.InputJsonValue,
      conditions: (isProduct ? { kind: "stoploss", action: "EXCLUDE", exclude: [], keep: [] } : []) as Prisma.InputJsonValue,
      actionType: m.actionType, maxBudgetCap: which === "BUDGET" ? hardBudgetCap() : null, exclusionCapPct: cap, cooldownHours: 24,
    },
  });
}

export async function applyRecommendation(ctx: Ctx, recId: string): Promise<ApplyOutcome> {
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to apply suggestions." };
  const rec = await db.agentRecommendation.findFirst({ where: { id: recId, orgId: ctx.orgId } });
  if (!rec) return { ok: false, error: "That suggestion no longer exists." };
  if (rec.status !== "PENDING") return { ok: false, error: "This suggestion was already handled." };
  const ref = rec.entityRef as unknown as Ref;
  const ev = rec.evidence as unknown as { rows?: { saving: number }[] };
  const saving = Number(rec.projectedSavings);
  const prefs = await getPrefs(ctx.orgId);
  const auto = !prefs.requireApproval && hasRole(ctx.role, "ADMIN");

  // Atomic claim: a double click or two people cannot apply it twice.
  const claim = await db.agentRecommendation.updateMany({ where: { id: recId, status: "PENDING" }, data: { status: "APPLIED", appliedAt: new Date() } });
  if (claim.count === 0) return { ok: false, error: "This suggestion was already handled." };
  const revert = () => db.agentRecommendation.update({ where: { id: recId }, data: { status: "PENDING", appliedAt: null } }).catch(() => undefined);
  const audit = (action: string, extra: Record<string, unknown> = {}) =>
    logAudit({ orgId: ctx.orgId, userId: ctx.userId, action, entity: "agentRecommendation", entityId: recId, after: { kind: rec.kind, entity: ref.name, change: ref.change, estimatedSaving: saving, ...extra } as Prisma.InputJsonValue });

  try {
    if (rec.kind === "CREATIVE_SWAP" || rec.kind === "FREQUENCY") {
      await audit("agent.recommendation.acknowledged");
      return { ok: true, state: "ACKNOWLEDGED", message: "Marked as done. Swap or add creatives in Creatives." };
    }

    let rule: AutomationRule;
    let snapshot: Record<string, unknown>;
    if (ref.type === "PRODUCT") {
      const product = await db.product.findFirst({ where: { id: ref.externalId, store: { orgId: ctx.orgId } }, select: { id: true } });
      if (!product) { await revert(); return { ok: false, error: "We could not find that product any more." }; }
      rule = await managedRule(ctx.orgId, "PRODUCT");
      snapshot = {
        kind: "PRODUCT", productAction: "EXCLUDE", productId: ref.externalId, conditions: [{ text: "Suggested by the Bleed Agent", actual: saving }],
        estSavedSpend: saving, estimated: true, action: { type: "EXCLUDE" }, entity: { level: "PRODUCT" }, source: "bleed-agent", recommendationId: recId,
      };
    } else {
      if (!ref.platform) { await revert(); return { ok: false, error: "Missing details for this suggestion." }; }
      const campaign = await db.campaign.findFirst({
        where: { externalId: ref.externalId, platform: ref.platform, adAccount: { orgId: ctx.orgId } },
        select: { status: true, budget: true, budgetType: true },
      });
      if (!campaign || campaign.status !== "ACTIVE") { await revert(); return { ok: false, error: "This campaign is no longer running, so there is nothing to change." }; }
      if (ref.change.action === "PAUSE") {
        rule = await managedRule(ctx.orgId, "PAUSE");
        snapshot = { entity: { platform: ref.platform, level: "CAMPAIGN" }, conditions: [{ text: "Suggested by the Bleed Agent", actual: saving }], action: { type: "PAUSE", change: { status: "PAUSED" } }, estSavedSpend: saving, source: "bleed-agent", recommendationId: recId };
      } else if (ref.change.action === "SET_BUDGET") {
        const current = campaign.budgetType === "DAILY" && campaign.budget ? Number(campaign.budget) : null;
        if (current === null || Math.abs(current - ref.change.from) > 0.5) { await revert(); return { ok: false, error: "The budget changed since this report. Run today's report again for a fresh suggestion." }; }
        rule = await managedRule(ctx.orgId, "BUDGET");
        snapshot = {
          entity: { platform: ref.platform, level: "CAMPAIGN" }, conditions: [{ text: "Suggested by the Bleed Agent", actual: saving }],
          budget: { current, proposed: ref.change.to, clamped: false }, action: { type: "SET_BUDGET", change: { dailyBudget: ref.change.to } }, estSavedSpend: saving, source: "bleed-agent", recommendationId: recId,
        };
      } else { await revert(); return { ok: false, error: "This suggestion cannot be applied automatically." }; }
    }

    const dup = await db.ruleRun.findFirst({ where: { ruleId: rule.id, entityExtId: ref.externalId, status: "PENDING_APPROVAL" }, select: { id: true } });
    if (dup) { await revert(); return { ok: false, error: "A change for this item is already waiting for approval in Rules." }; }
    const run = await db.ruleRun.create({
      data: { ruleId: rule.id, entityExtId: ref.externalId, entityName: ref.name, status: "PENDING_APPROVAL", snapshot: snapshot as Prisma.InputJsonValue, message: "Waiting for approval" },
    });
    await db.agentRecommendation.update({ where: { id: recId }, data: { entityRef: { ...(rec.entityRef as object), ruleRunId: run.id } as Prisma.InputJsonValue } });

    if (!auto) {
      // Handled but not yet applied: reflect that honestly (status stays PENDING until approved).
      await db.agentRecommendation.update({ where: { id: recId }, data: { status: "PENDING", appliedAt: null } });
      await audit("agent.recommendation.queued_for_approval", { ruleRunId: run.id });
      return { ok: true, state: "WAITING_APPROVAL", ruleRunId: run.id, message: "Sent for approval. Nothing has changed on your ad account yet. Approve it under Rules." };
    }
    const approved = await db.ruleRun.updateMany({ where: { id: run.id, status: "PENDING_APPROVAL" }, data: { approvedById: ctx.userId } });
    if (approved.count === 0) return { ok: false, error: "This was already handled." };
    const out = await executeRun(rule, { ...run, approvedById: ctx.userId }, ctx.userId);
    await audit("agent.recommendation.applied", { ruleRunId: run.id, result: out.status });
    if (out.status !== "APPLIED") { await revert(); return { ok: false, error: out.message }; }
    return { ok: true, state: "APPLIED", ruleRunId: run.id, message: out.message };
  } catch (e) {
    console.error("[agent] apply failed", e instanceof Error ? e.message : "unknown");
    await revert();
    return { ok: false, error: "Something went wrong. Nothing was changed." };
  }
}

export async function dismissRecommendation(ctx: Ctx, recId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const r = await db.agentRecommendation.updateMany({ where: { id: recId, orgId: ctx.orgId, status: "PENDING" }, data: { status: "DISMISSED" } });
  if (r.count === 0) return { ok: false, error: "This suggestion was already handled." };
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "agent.recommendation.dismissed", entity: "agentRecommendation", entityId: recId });
  return { ok: true };
}

/** For a recommendation waiting on an approval: what happened to it? Syncs the recommendation status when the approval was applied. */
export async function reconcileApprovals(orgId: string, recs: { id: string; status: string; entityRef: unknown }[]): Promise<Map<string, { state: "WAITING" | "APPLIED" | "FAILED"; message: string | null }>> {
  const out = new Map<string, { state: "WAITING" | "APPLIED" | "FAILED"; message: string | null }>();
  const ids = recs.map((r) => [r.id, (r.entityRef as { ruleRunId?: string } | null)?.ruleRunId] as const).filter((x): x is readonly [string, string] => !!x[1]);
  if (ids.length === 0) return out;
  const runs = await db.ruleRun.findMany({ where: { id: { in: ids.map((i) => i[1]) }, rule: { orgId } }, select: { id: true, status: true, message: true } });
  const byId = new Map(runs.map((r) => [r.id, r]));
  for (const [recId, runId] of ids) {
    const r = byId.get(runId);
    if (!r) continue;
    if (r.status === "PENDING_APPROVAL") out.set(recId, { state: "WAITING", message: null });
    else if (r.status === "APPLIED") {
      out.set(recId, { state: "APPLIED", message: r.message });
      await db.agentRecommendation.updateMany({ where: { id: recId, status: "PENDING" }, data: { status: "APPLIED", appliedAt: new Date() } });
    } else out.set(recId, { state: "FAILED", message: r.message });
  }
  return out;
}
