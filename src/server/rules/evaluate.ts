import type { AutomationRule, Prisma, RuleRun } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { sendEmail } from "@/server/notify";
import { changeEntity } from "@/server/campaigns/manage";
import type { EntityChange } from "@/lib/campaigns/types";
import { formatInr } from "@/lib/format";
import { executeProductRun, runProductRule } from "./product-rules";
import { executeCreativeRun, parseCreativeScope, runCreativeRule } from "./creative-rules";
import { parseProductSettings } from "./product-eval";
import {
  DEFAULT_MAX_DAILY_BUDGET_INR, MAX_WINDOW_DAYS, addDays, decideBudget, evaluateConditions, hasEnoughData,
  inCooldown, parseConditions, parseScope, parseWindow, type DayMetrics, type RuleCondition,
} from "./conditions";

export interface EntityInfo {
  platform: "META" | "GOOGLE";
  level: "CAMPAIGN" | "ADSET";
  externalId: string;
  name: string;
  status: string;
  budget: number | null;
}

interface Snapshot {
  entity: { platform: "META" | "GOOGLE"; level: "CAMPAIGN" | "ADSET" };
  conditions: { text: string; actual: number | null; perDay?: (number | null)[] }[];
  budget?: { current: number; proposed: number; clamped: boolean };
  /** The exact action proposed (and shown to the approver). Applied as-is on approval. */
  action?: { type: string; change: EntityChange | null };
}

/** Pending approvals older than this are expired instead of applied. */
export const APPROVAL_MAX_AGE_HOURS = 48;

export function hardBudgetCap(): number {
  const n = Number(process.env.MAX_DAILY_BUDGET_INR);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_DAILY_BUDGET_INR;
}

/** Today's date in Asia/Kolkata as YYYY-MM-DD. */
export function istToday(now: Date): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

const OP_TEXT = { ">": "above", "<": "below", ">=": "at least", "<=": "at most" } as const;
export function describeCondition(c: RuleCondition): string {
  const w = parseWindow(c.window, c.consecutive);
  const span = !w ? c.window : w.consecutive ? `${w.days} days in a row` : `the last ${w.days} day${w.days > 1 ? "s" : ""}`;
  return `${c.metric.toUpperCase() === "ROAS" ? "ROAS" : c.metric} ${OP_TEXT[c.op]} ${c.value} over ${span}`;
}

/** Entities in a rule's scope that the action could apply to. */
export async function resolveEntities(rule: AutomationRule): Promise<EntityInfo[]> {
  const scope = parseScope(rule.scope);
  const wantStatus = rule.actionType === "ENABLE" ? "PAUSED" : "ACTIVE";
  const platformFilter = rule.platform === "META" || rule.platform === "GOOGLE" ? rule.platform : { in: ["META", "GOOGLE"] as ("META" | "GOOGLE")[] };
  const nameFilter = scope.nameContains ? { contains: scope.nameContains, mode: "insensitive" as const } : undefined;
  const catFilter = scope.categories?.length ? { in: scope.categories as ("PERFORMANCE" | "BRANDING" | "RETENTION" | "UNCATEGORIZED")[] } : undefined;
  const campaignWhere: Prisma.CampaignWhereInput = {
    platform: platformFilter,
    adAccount: { orgId: rule.orgId, isEnabled: true },
    ...(catFilter ? { spendCategory: catFilter } : {}),
  };
  if (scope.level === "CAMPAIGN") {
    const rows = await db.campaign.findMany({ where: { ...campaignWhere, status: wantStatus, ...(nameFilter ? { name: nameFilter } : {}) } });
    return rows.map((c) => ({
      platform: c.platform as "META" | "GOOGLE", level: "CAMPAIGN", externalId: c.externalId, name: c.name, status: c.status,
      budget: c.budgetType === "DAILY" && c.budget ? Number(c.budget) : null,
    }));
  }
  const rows = await db.adSet.findMany({
    where: { campaign: campaignWhere, status: wantStatus, ...(nameFilter ? { name: nameFilter } : {}) },
    include: { campaign: { select: { platform: true } } },
  });
  return rows.map((a) => ({
    platform: a.campaign.platform as "META" | "GOOGLE", level: "ADSET", externalId: a.externalId, name: a.name, status: a.status,
    budget: a.budget ? Number(a.budget) : null,
  }));
}

async function loadInsights(orgId: string, level: "CAMPAIGN" | "ADSET", ids: string[], today: string, days: number) {
  const since = new Date(`${addDays(today, -days)}T00:00:00Z`);
  const rows = await db.insightDaily.findMany({
    where: { orgId, level, entityExtId: { in: ids }, date: { gte: since } },
    select: { entityExtId: true, date: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true, frequency: true },
  });
  const map = new Map<string, DayMetrics[]>();
  for (const r of rows) {
    const d: DayMetrics = {
      date: r.date.toISOString().slice(0, 10), spend: Number(r.spend), impressions: Number(r.impressions), clicks: Number(r.clicks),
      purchases: Number(r.purchases), purchaseValue: Number(r.purchaseValue), frequency: r.frequency == null ? null : Number(r.frequency),
    };
    const list = map.get(r.entityExtId);
    if (list) list.push(d); else map.set(r.entityExtId, [d]);
  }
  return map;
}

export interface Match { entity: EntityInfo; snapshot: Snapshot; change: EntityChange | null; blockedReason?: string }

/** Pure-ish: which entities match this rule right now. Reads db, writes nothing. */
export async function findMatches(rule: AutomationRule, now: Date): Promise<{ evaluated: number; matches: Match[]; skipped: number }> {
  const conditions = parseConditions(rule.conditions);
  const scope = parseScope(rule.scope);
  const entities = await resolveEntities(rule);
  if (conditions.length === 0 || entities.length === 0) return { evaluated: entities.length, matches: [], skipped: 0 };
  const today = istToday(now);
  const insights = await loadInsights(rule.orgId, scope.level, entities.map((e) => e.externalId), today, MAX_WINDOW_DAYS + 1);
  const since = new Date(now.getTime() - rule.cooldownHours * 3_600_000);
  const recent = await db.ruleRun.findMany({
    where: { ruleId: rule.id, status: { in: ["APPLIED", "PENDING_APPROVAL", "FAILED"] }, createdAt: { gte: since } },
    select: { entityExtId: true, createdAt: true },
  });
  const lastBy = new Map<string, Date>();
  for (const r of recent) { const p = lastBy.get(r.entityExtId); if (!p || r.createdAt > p) lastBy.set(r.entityExtId, r.createdAt); }

  const matches: Match[] = [];
  let skipped = 0;
  for (const entity of entities) {
    const rows = insights.get(entity.externalId) ?? [];
    if (inCooldown(lastBy.get(entity.externalId), rule.cooldownHours, now)) { skipped++; continue; }
    // Money guard: pause/scale rules always need some real spend, and every day in the window must have synced data.
    const minSpend = rule.actionType === "NOTIFY_ONLY" ? (scope.minSpend ?? 0) : Math.max(scope.minSpend ?? 0, 1);
    const longest = Math.max(1, ...conditions.map((c) => parseWindow(c.window, c.consecutive)?.days ?? 1));
    const have = new Set(rows.filter((r) => r.date >= addDays(today, -longest) && r.date < today).map((r) => r.date)).size;
    if (have < longest) { skipped++; continue; }
    if (!hasEnoughData(conditions, rows, today, minSpend)) { skipped++; continue; }
    const res = evaluateConditions(conditions, rows, today);
    if (!res.pass) continue;
    const snapshot: Snapshot = {
      entity: { platform: entity.platform, level: entity.level },
      conditions: res.results.map((r) => ({ text: describeCondition(r.condition), actual: r.value, perDay: r.perDay })),
    };
    const built = buildChange(rule, entity);
    if (built.change && "budget" in built) snapshot.budget = built.budget;
    snapshot.action = { type: rule.actionType, change: built.change };
    matches.push({ entity, snapshot, change: built.change, blockedReason: built.blockedReason });
  }
  return { evaluated: entities.length, matches, skipped };
}

export function buildChange(rule: Pick<AutomationRule, "actionType" | "actionValue" | "maxBudgetCap" | "scope">, entity: EntityInfo):
  { change: EntityChange | null; blockedReason?: string; budget?: { current: number; proposed: number; clamped: boolean } } {
  switch (rule.actionType) {
    case "NOTIFY_ONLY": return { change: null };
    case "PAUSE": return { change: { status: "PAUSED" } };
    case "ENABLE": return { change: { status: "ACTIVE" } };
    default: {
      const d = decideBudget({
        actionType: rule.actionType, actionValue: rule.actionValue == null ? null : Number(rule.actionValue), current: entity.budget,
        maxBudgetCap: rule.maxBudgetCap == null ? null : Number(rule.maxBudgetCap), minBudget: parseScope(rule.scope).minBudget ?? null, hardCap: hardBudgetCap(),
      });
      if (!d.ok) return { change: null, blockedReason: d.reason };
      return { change: { dailyBudget: d.newBudget }, budget: { current: entity.budget ?? 0, proposed: d.newBudget, clamped: d.clamped } };
    }
  }
}

function describeAction(rule: AutomationRule, m: Match): string {
  switch (rule.actionType) {
    case "PAUSE": return "pause it";
    case "ENABLE": return "turn it back on";
    case "NOTIFY_ONLY": return "just alert you";
    default: return m.snapshot.budget ? `change daily budget from ${formatInr(m.snapshot.budget.current)} to ${formatInr(m.snapshot.budget.proposed)}` : "change its budget";
  }
}

/** Executes a RuleRun's action (called for auto-apply and approvals). Never throws. */
export async function executeRun(rule: AutomationRule, run: RuleRun, userId: string | null): Promise<{ status: "APPLIED" | "FAILED" | "SKIPPED"; message: string }> {
  if (rule.entityType === "PRODUCT") return executeProductRun(rule, run, userId);
  if (rule.entityType === "CREATIVE" || rule.entityType === "AD") return executeCreativeRun(rule, run, userId);
  const snap = run.snapshot as unknown as Snapshot | null;
  const finish = async (status: "APPLIED" | "FAILED" | "SKIPPED", message: string) => {
    await db.ruleRun.update({ where: { id: run.id }, data: { status, message, appliedAt: status === "APPLIED" ? new Date() : null } });
    return { status, message };
  };
  try {
    if (!snap?.entity) return finish("FAILED", "Missing details for this action.");
    if (rule.actionType === "NOTIFY_ONLY") {
      await logAudit({ orgId: rule.orgId, userId, action: "rule.applied", entity: "rule", entityId: rule.id, after: { entityExtId: run.entityExtId, action: "NOTIFY_ONLY" } });
      return finish("APPLIED", "Alert sent. No changes were made on the ad platform.");
    }
    // Apply exactly what the approver saw; never re-derive from the (possibly edited) rule.
    if (userId !== null && Date.now() - run.createdAt.getTime() > APPROVAL_MAX_AGE_HOURS * 3_600_000) {
      return finish("SKIPPED", "Skipped: this suggestion is more than 48 hours old. It will be re-checked on the next run.");
    }
    if (!snap.action || snap.action.type !== rule.actionType) return finish("SKIPPED", "Skipped: the rule was edited after this suggestion was made.");
    const change = snap.action.change;
    if (!change) return finish("SKIPPED", "Skipped: nothing to change.");
    const entities = await resolveEntities(rule);
    const entity = entities.find((e) => e.externalId === run.entityExtId && e.level === snap.entity.level);
    if (!entity) return finish("SKIPPED", "Skipped: this item is no longer in the right state (already paused/changed or removed).");
    if (snap.budget && entity.budget !== snap.budget.current) return finish("SKIPPED", "Skipped: the budget changed since this suggestion was made.");
    const built = { change };
    const res = await changeEntity({
      orgId: rule.orgId, userId, platform: entity.platform, level: entity.level, externalId: entity.externalId, change: built.change,
      confirmedLargeIncrease: userId !== null,
      ruleMaxBudgetCap: rule.maxBudgetCap == null ? null : Number(rule.maxBudgetCap),
    });
    if (res.needsConfirmation) return finish("SKIPPED", `Skipped for safety: ${res.needsConfirmation.reason}`);
    if (!res.ok) return finish("FAILED", res.error ?? "The platform did not accept the change.");
    await logAudit({
      orgId: rule.orgId, userId, action: "rule.applied", entity: "rule", entityId: rule.id,
      before: (res.before ?? {}) as Prisma.InputJsonValue, after: { entityExtId: run.entityExtId, change: built.change, ...(res.after ?? {}) } as unknown as Prisma.InputJsonValue,
    });
    return finish("APPLIED", "Done. Changes can take a few minutes to show on the platform.");
  } catch (e) {
    console.error("[rules] execute failed", e instanceof Error ? e.message : "unknown");
    return finish("FAILED", "Something went wrong applying this action. Nothing was changed.");
  }
}

async function notifyRule(rule: AutomationRule, lines: string[], pending: boolean) {
  if (rule.notifyEmails.length === 0 || lines.length === 0) return;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<p>Your rule <b>${esc(rule.name)}</b> found ${lines.length} item${lines.length > 1 ? "s" : ""}.${pending ? " They are waiting for your approval in AdPilot under Rules." : ""}</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
  await sendEmail({ to: rule.notifyEmails, subject: `AdPilot rule: ${rule.name}`, html });
}

export async function evaluateOrgRules(orgId: string, opts: { dryRun?: boolean; nowIso?: string } = {}): Promise<{ evaluated: number; matched: number; created: number }> {
  const now = opts.nowIso ? new Date(opts.nowIso) : new Date();
  const rules = await db.automationRule.findMany({ where: { orgId, isEnabled: true } });
  let evaluated = 0, matched = 0, created = 0;
  for (const rule of rules) {
    try {
      if (rule.entityType === "PRODUCT" || rule.entityType === "CREATIVE" || rule.entityType === "AD") {
        // Product / creative / ad rules have their own evaluators and a run-frequency setting.
        const every = rule.entityType === "PRODUCT" ? parseProductSettings(rule.scope).runEveryHours : parseCreativeScope(rule.scope).runEveryHours;
        if (!opts.dryRun && rule.lastRunAt && now.getTime() - rule.lastRunAt.getTime() < every * 3_600_000 - 60_000) continue;
        if (opts.dryRun) continue;
        const r = rule.entityType === "PRODUCT" ? await runProductRule(rule, { now }) : await runCreativeRule(rule, { now });
        evaluated += 1; matched += r.items.length; created += r.created;
        continue;
      }
      const r = await findMatches(rule, now);
      evaluated += r.evaluated;
      matched += r.matches.length;
      if (opts.dryRun) continue;
      const lines: string[] = [];
      for (const m of r.matches) {
        const blocked = m.blockedReason && rule.actionType !== "NOTIFY_ONLY";
        const run = await db.ruleRun.create({
          data: {
            ruleId: rule.id, entityExtId: m.entity.externalId, entityName: m.entity.name,
            status: blocked ? "SKIPPED" : "PENDING_APPROVAL", snapshot: m.snapshot as unknown as Prisma.InputJsonValue,
            message: blocked ? `Skipped: ${m.blockedReason}` : "Waiting for approval",
          },
        });
        created++;
        if (blocked) continue;
        let final: string = "PENDING_APPROVAL";
        if (!rule.requireApproval || rule.actionType === "NOTIFY_ONLY") final = (await executeRun(rule, run, null)).status;
        lines.push(`${m.entity.name}: ${m.snapshot.conditions.map((c) => c.text).join(" and ")}. Action: ${describeAction(rule, m)}${final === "PENDING_APPROVAL" ? " (needs approval)" : final === "APPLIED" ? " (done)" : ` (${final.toLowerCase()})`}.`);
      }
      await notifyRule(rule, lines, rule.requireApproval && rule.actionType !== "NOTIFY_ONLY");
    } catch (e) {
      console.error("[rules] rule failed", rule.id, e instanceof Error ? e.message : "unknown");
    }
  }
  return { evaluated, matched, created };
}

