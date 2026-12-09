"use server";
/**
 * Rules API for page builders (see docs/RULES_API.md). Every function checks the signed-in user's org and role.
 * Money safety: nothing here bypasses the guards in src/server/campaigns/{manage,guards}.ts or the approval default.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AutomationRule, Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { getMetric, validateCondition, type RuleEntityType } from "@/lib/rules/catalogues";
import type { EntityRuleDraft } from "@/lib/rules/entity-templates";
import { describeEntityRule } from "@/lib/rules/entity-sentence";
import { describeRule } from "@/components/rules/rule-sentence";
import { parseConditions, parseScope } from "./conditions";
import { parseCatalogueConditions } from "./catalogue-eval";
import { DEFAULT_EXCLUSION_CAP_PCT, parseExemptionIds, parseProductSettings } from "./product-eval";
import { capPctOf, dryRunProductRule, runProductRule } from "./product-rules";
import { dryRunCreativeRule, parseCreativeScope, runCreativeRule } from "./creative-rules";
import { runNow, saveRule as saveCampaignRule, toggleRule as toggleCampaignRule } from "./actions";
import { buildRunLogCsv } from "./run-log";
import type {
  ApiResult, DryRunOutput, ExemptionItem, ProductHit, RuleHistoryItem, RuleListItem, RunOutput, StoplossSummary,
} from "./api-types";

const ENTITY_TYPES = ["CAMPAIGN", "ADSET", "PRODUCT", "CREATIVE", "AD"] as const;
const CAMPAIGN_TYPES = ["CAMPAIGN", "ADSET"];
const isCampaignType = (t: string) => CAMPAIGN_TYPES.includes(t);

async function ctxFor(orgId: string | undefined, min: "VIEWER" | "MARKETER" | "ADMIN") {
  const ctx = await requireOrgContext();
  if (orgId && orgId !== ctx.orgId) return { error: "You do not have access to that workspace." } as const;
  if (!hasRole(ctx.role, min)) return { error: min === "ADMIN" ? "Only an Admin can do this." : "You need Marketer access to do this." } as const;
  return { ctx } as const;
}

const refresh = () => {
  for (const p of ["/rules", "/product-intelligence/stoploss", "/campaign-manager/automation", "/creative-manager/automation"]) revalidatePath(p);
};

function draftOf(r: AutomationRule): EntityRuleDraft {
  const entityType = r.entityType as RuleEntityType;
  const base = (r.scope && typeof r.scope === "object" ? r.scope : {}) as Record<string, unknown>;
  const ps = parseProductSettings(base);
  const cs = parseCreativeScope(base);
  return {
    name: r.name, entityType, conditions: parseCatalogueConditions(entityType, r.conditions),
    actionType: r.actionType === "ENABLE" ? "ENABLE" : r.actionType === "NOTIFY_ONLY" ? "NOTIFY_ONLY" : "PAUSE",
    requireApproval: r.requireApproval, cooldownHours: r.cooldownHours, notifyEmails: r.notifyEmails,
    platform: r.platform === "META" || r.platform === "GOOGLE" ? r.platform : null,
    exclusionCapPct: r.exclusionCapPct == null ? null : Number(r.exclusionCapPct), exemptions: parseExemptionIds(r.exemptions),
    settings: entityType === "PRODUCT"
      ? { protectRevenue: ps.protectRevenue, autoReinclude: ps.autoReinclude, minSpend: ps.minSpend, runEveryHours: ps.runEveryHours }
      : { minSpend: cs.minSpend, runEveryHours: cs.runEveryHours, preset: cs.preset },
  };
}

export async function listRules(orgId: string, entityType: RuleEntityType): Promise<ApiResult<{ rules: RuleListItem[] }>> {
  const g = await ctxFor(orgId, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const where: Prisma.AutomationRuleWhereInput = { orgId: g.ctx.orgId, entityType: isCampaignType(entityType) ? { in: ["CAMPAIGN", "ADSET"] } : entityType };
  const rows = await db.automationRule.findMany({ where, orderBy: { createdAt: "desc" } });
  const pend = await db.ruleRun.groupBy({ by: ["ruleId"], where: { ruleId: { in: rows.map((r) => r.id) }, status: "PENDING_APPROVAL" }, _count: { _all: true } });
  const pm = new Map(pend.map((p) => [p.ruleId, p._count._all]));
  const rules = rows.map((r): RuleListItem => {
    const common = { id: r.id, name: r.name, entityType: r.entityType as RuleEntityType, isEnabled: r.isEnabled, requireApproval: r.requireApproval, lastRunAt: r.lastRunAt?.toISOString() ?? null, pendingCount: pm.get(r.id) ?? 0 };
    if (isCampaignType(r.entityType)) {
      return { ...common, summary: describeRule({ name: r.name, platform: r.platform === "META" || r.platform === "GOOGLE" ? r.platform : null, scope: parseScope(r.scope), conditions: parseConditions(r.conditions), actionType: r.actionType, actionValue: r.actionValue == null ? null : Number(r.actionValue), maxBudgetCap: r.maxBudgetCap == null ? null : Number(r.maxBudgetCap), cooldownHours: r.cooldownHours, notifyEmails: r.notifyEmails, requireApproval: r.requireApproval }) };
    }
    const draft = draftOf(r);
    return { ...common, summary: describeEntityRule(draft), draft };
  });
  return { ok: true, rules };
}

const condSchema = z.object({
  metric: z.string().min(1), op: z.enum(["gt", "gte", "lt", "lte", "eq", "neq"]),
  value: z.number().finite().min(0).max(1e9), windowDays: z.number().int().min(1).max(30).optional(),
});
const entitySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Give the rule a name").max(80),
  entityType: z.enum(["PRODUCT", "CREATIVE", "AD"]),
  conditions: z.array(condSchema).min(1, "Add at least one condition").max(5),
  actionType: z.enum(["PAUSE", "ENABLE", "NOTIFY_ONLY"]),
  requireApproval: z.boolean(),
  cooldownHours: z.number().int().min(1).max(720),
  notifyEmails: z.array(z.string().email()).max(10).default([]),
  platform: z.enum(["META", "GOOGLE"]).nullable().default(null),
  exclusionCapPct: z.number().min(1).max(100).nullable().default(null),
  exemptions: z.array(z.string()).max(500).default([]),
  settings: z.object({
    protectRevenue: z.object({ value: z.number().positive().max(1e9), windowDays: z.number().int().min(1).max(30) }).optional(),
    autoReinclude: z.boolean().optional(),
    minSpend: z.number().min(0).max(1e8).optional(),
    runEveryHours: z.number().int().min(1).max(720).optional(),
    preset: z.string().max(40).optional(),
  }).default({}),
  confirmText: z.string().optional(),
});

/**
 * Create or update a rule. PRODUCT / CREATIVE / AD rules use EntityRuleDraft (+ optional id).
 * Campaign / ad set rules (entityType CAMPAIGN or ADSET, or absent) are passed to the existing campaign saver unchanged.
 */
export async function saveRule(raw: unknown): Promise<ApiResult<{ id: string }>> {
  const et = (raw && typeof raw === "object" ? (raw as { entityType?: string }).entityType : undefined) ?? "CAMPAIGN";
  if (!ENTITY_TYPES.includes(et as (typeof ENTITY_TYPES)[number])) return { ok: false, error: "Unknown rule type." };
  if (isCampaignType(et)) return saveCampaignRule(raw);

  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const { ctx } = g;
  const p = entitySchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check the form." };
  const r = p.data;
  const entity = r.entityType;

  for (const c of r.conditions) {
    const errs = validateCondition(entity, c);
    if (errs.length) return { ok: false, error: errs[0]! };
    const m = getMetric(entity, c.metric)!;
    if (m.windows.length > 0 && c.windowDays == null) return { ok: false, error: `Pick how many days to look back for ${m.label}.` };
  }
  if (entity !== "PRODUCT" && r.actionType === "ENABLE") return { ok: false, error: "Ads and creatives can be paused or flagged, not switched on, by a rule." };
  if (r.actionType === "PAUSE" && entity !== "PRODUCT" && !r.conditions.some((c) => c.windowDays || c.metric === "linkedStock")) {
    return { ok: false, error: "Add a condition about recent performance or stock, so the rule cannot pause everything." };
  }

  const existing = r.id ? await db.automationRule.findFirst({ where: { id: r.id, orgId: ctx.orgId } }) : null;
  if (r.id && !existing) return { ok: false, error: "That rule no longer exists." };
  if (existing && existing.entityType !== entity) return { ok: false, error: "A rule's type cannot be changed." };
  const needsAdmin = !r.requireApproval || existing?.requireApproval === false;
  if (needsAdmin && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can create or edit rules that act without approval." };
  if (!r.requireApproval && existing?.requireApproval !== false && r.confirmText?.trim().toUpperCase() !== "NO APPROVAL") {
    return { ok: false, error: 'To act without approval, type "NO APPROVAL" to confirm.' };
  }

  if (entity === "PRODUCT") {
    // Raising the "most I will exclude" limit is a safety change: Admin only.
    const prev = existing?.exclusionCapPct == null ? DEFAULT_EXCLUSION_CAP_PCT : Number(existing.exclusionCapPct);
    if ((r.exclusionCapPct ?? DEFAULT_EXCLUSION_CAP_PCT) > prev && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can raise the exclusion limit." };
  }
  if (r.exemptions.length) {
    const ok = await db.product.count({ where: { id: { in: r.exemptions }, store: { orgId: ctx.orgId } } });
    if (ok !== new Set(r.exemptions).size) return { ok: false, error: "One of the never-exclude products was not found." };
  }

  const data = {
    name: r.name, platform: r.platform, entityType: entity, conditions: r.conditions as unknown as Prisma.InputJsonValue,
    scope: { ...r.settings } as unknown as Prisma.InputJsonValue, actionType: r.actionType, actionValue: null, maxBudgetCap: null,
    cooldownHours: r.cooldownHours, notifyEmails: r.notifyEmails, requireApproval: r.requireApproval,
    exemptions: entity === "PRODUCT" ? (r.exemptions as unknown as Prisma.InputJsonValue) : undefined,
    exclusionCapPct: entity === "PRODUCT" ? r.exclusionCapPct : null,
  };
  const saved = existing
    ? await db.automationRule.update({ where: { id: existing.id }, data })
    : await db.automationRule.create({ data: { ...data, orgId: ctx.orgId, isEnabled: true } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: existing ? "rule.updated" : "rule.created", entity: "rule", entityId: saved.id,
    before: existing ? ({ requireApproval: existing.requireApproval, actionType: existing.actionType } as Prisma.InputJsonValue) : undefined,
    after: { name: saved.name, entityType: entity, requireApproval: saved.requireApproval, actionType: saved.actionType } as Prisma.InputJsonValue,
  });
  refresh();
  return { ok: true, id: saved.id };
}

export async function toggleRule(ruleId: string, enabled: boolean): Promise<ApiResult> {
  const r = await toggleCampaignRule(ruleId, enabled);
  refresh();
  return r;
}

/** Copies a rule. The copy is switched off and asks for approval, whatever the original did. */
export async function duplicateRule(ruleId: string): Promise<ApiResult<{ id: string }>> {
  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const src = await db.automationRule.findFirst({ where: { id: ruleId, orgId: g.ctx.orgId } });
  if (!src) return { ok: false, error: "That rule no longer exists." };
  const copy = await db.automationRule.create({
    data: {
      orgId: src.orgId, name: `Copy of ${src.name}`.slice(0, 80), isEnabled: false, requireApproval: true, platform: src.platform,
      scope: (src.scope ?? {}) as Prisma.InputJsonValue, conditions: (src.conditions ?? []) as Prisma.InputJsonValue, actionType: src.actionType,
      actionValue: src.actionValue, maxBudgetCap: src.maxBudgetCap, cooldownHours: src.cooldownHours, notifyEmails: src.notifyEmails,
      entityType: src.entityType, exemptions: (src.exemptions ?? undefined) as Prisma.InputJsonValue | undefined, exclusionCapPct: src.exclusionCapPct,
    },
  });
  await logAudit({ orgId: src.orgId, userId: g.ctx.userId, action: "rule.created", entity: "rule", entityId: copy.id, after: { name: copy.name, duplicatedFrom: src.id } as Prisma.InputJsonValue });
  refresh();
  return { ok: true, id: copy.id };
}

async function load(ruleId: string, orgId: string) {
  return db.automationRule.findFirst({ where: { id: ruleId, orgId } });
}

/** Dry run: what would this rule do right now? Writes nothing (no run rows, no set changes, no notifications, no audit entries). */
export async function runRuleDry(ruleId: string): Promise<ApiResult<{ result: DryRunOutput }>> {
  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const rule = await load(ruleId, g.ctx.orgId);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  const entityType = rule.entityType as RuleEntityType;
  if (entityType === "PRODUCT") {
    const r = await dryRunProductRule(rule);
    return { ok: true, result: {
      entityType, note: r.note, estSavedSpend: r.estSavedSpend, capPct: r.capPct, capHit: r.capHit,
      items: r.items.map((i) => ({ id: i.productId, name: i.title, why: i.triggers.map((t) => t.text).join(" and "), action: i.action === "EXCLUDE" ? "Keep out of ads" : i.action === "INCLUDE" ? "Put back into ads" : "Flag only", estSavedSpend: i.estSavedSpend })),
      left: r.blocked.map((b) => ({ id: b.productId, name: b.title, text: b.text })),
    } };
  }
  if (entityType === "CREATIVE" || entityType === "AD") {
    const r = await dryRunCreativeRule(rule);
    return { ok: true, result: { entityType, note: r.note, estSavedSpend: 0, left: [], items: r.items.map((i) => ({ id: i.entityId, name: i.name, why: i.why, action: rule.actionType === "PAUSE" ? (i.adCount > 1 ? `Pause ${i.adCount} ads` : "Pause") : "Flag only" })) } };
  }
  const r = await runNow(ruleId);
  if (!r.ok) return r;
  return { ok: true, result: { entityType, note: r.note, estSavedSpend: 0, left: [], items: r.items.map((i, k) => ({ id: String(k), name: i.name, why: i.why, action: i.action })) } };
}

/** Live run of one product / creative / ad rule now. Applies only if the rule does not require approval; otherwise creates approvals. */
export async function runRule(ruleId: string): Promise<ApiResult<{ result: RunOutput }>> {
  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const rule = await load(ruleId, g.ctx.orgId);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (!rule.requireApproval && !hasRole(g.ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can run a rule that acts without approval." };
  if (isCampaignType(rule.entityType)) return { ok: false, error: "Campaign rules run automatically each day. Use the preview to see what they would do." };
  const entityType = rule.entityType as RuleEntityType;
  let out: RunOutput;
  if (entityType === "PRODUCT") {
    const r = await runProductRule(rule, { userId: g.ctx.userId });
    out = { entityType, note: r.note, estSavedSpend: r.estSavedSpend, capPct: r.capPct, capHit: r.capHit, created: r.created, applied: r.applied, pending: r.pending,
      items: r.items.map((i) => ({ id: i.productId, name: i.title, why: i.triggers.map((t) => t.text).join(" and "), action: i.action === "EXCLUDE" ? "Keep out of ads" : i.action === "INCLUDE" ? "Put back into ads" : "Flag only", estSavedSpend: i.estSavedSpend })),
      left: r.blocked.map((b) => ({ id: b.productId, name: b.title, text: b.text })) };
  } else {
    const r = await runCreativeRule(rule, { userId: g.ctx.userId });
    out = { entityType, note: r.note, estSavedSpend: 0, left: [], created: r.created, applied: r.applied, pending: r.pending, items: r.items.map((i) => ({ id: i.entityId, name: i.name, why: i.why, action: "Pause" })) };
  }
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "rule.run_manual", entity: "rule", entityId: rule.id, after: { created: out.created, applied: out.applied, pending: out.pending } });
  refresh();
  return { ok: true, result: out };
}

export async function ruleHistory(ruleId: string, limit = 100): Promise<ApiResult<{ items: RuleHistoryItem[] }>> {
  const g = await ctxFor(undefined, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const rule = await load(ruleId, g.ctx.orgId);
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  const runs = await db.ruleRun.findMany({ where: { ruleId }, orderBy: { createdAt: "desc" }, take: Math.min(500, Math.max(1, limit)) });
  return { ok: true, items: runs.map((r) => {
    const s = (r.snapshot ?? {}) as { productAction?: string; action?: { type?: string }; conditions?: { text?: string }[]; estSavedSpend?: number };
    return {
      id: r.id, createdAt: r.createdAt.toISOString(), entityName: r.entityName ?? r.entityExtId, entityId: r.entityExtId, status: r.status, message: r.message,
      action: s.productAction ?? s.action?.type ?? "", triggers: (s.conditions ?? []).map((c) => c.text ?? ""), estSavedSpend: s.productAction === "EXCLUDE" && typeof s.estSavedSpend === "number" ? s.estSavedSpend : null,
    };
  }) };
}

const rangeSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** CSV of every run for an entity type in a date range (IST dates, inclusive). Returned as text for the client to download. */
export async function exportRunLog(orgId: string, entityType: RuleEntityType, range: { from: string; to: string }): Promise<ApiResult<{ filename: string; csv: string; rowCount: number }>> {
  const g = await ctxFor(orgId, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const p = rangeSchema.safeParse(range);
  if (!p.success) return { ok: false, error: "Pick a valid date range." };
  const from = new Date(new Date(`${p.data.from}T00:00:00Z`).getTime() - 5.5 * 3_600_000);
  const to = new Date(new Date(`${p.data.to}T00:00:00Z`).getTime() + 24 * 3_600_000 - 5.5 * 3_600_000);
  if (!(from < to)) return { ok: false, error: "The start date must be before the end date." };
  if (to.getTime() - from.getTime() > 400 * 86_400_000) return { ok: false, error: "Pick a range of up to 13 months." };
  const runs = await db.ruleRun.findMany({
    where: { rule: { orgId: g.ctx.orgId, entityType: isCampaignType(entityType) ? { in: ["CAMPAIGN", "ADSET"] } : entityType }, createdAt: { gte: from, lt: to } },
    orderBy: { createdAt: "desc" }, take: 20000, include: { rule: { select: { name: true, entityType: true } } },
  });
  const csv = buildRunLogCsv(runs.map((r) => ({
    createdAt: r.createdAt, ruleName: r.rule.name, entityType: r.rule.entityType.toLowerCase(), entityName: r.entityName, entityExtId: r.entityExtId, status: r.status,
    message: r.message, snapshot: r.snapshot, approvedById: r.approvedById, appliedAt: r.appliedAt,
  })));
  return { ok: true, filename: `adpilot-${entityType.toLowerCase()}-rule-log-${p.data.from}-to-${p.data.to}.csv`, csv, rowCount: runs.length };
}

/* ---------- Exemptions ("never exclude") ---------- */

export async function listExemptions(orgId: string): Promise<ApiResult<{ items: ExemptionItem[] }>> {
  const g = await ctxFor(orgId, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const rows = await db.stoplossExemption.findMany({ where: { orgId: g.ctx.orgId }, orderBy: { createdAt: "desc" }, include: { product: { select: { title: true } } } });
  return { ok: true, items: rows.map((r) => ({ productId: r.productId, title: r.product.title, note: r.note, createdAt: r.createdAt.toISOString() })) };
}

export async function addExemption(productId: string, note?: string): Promise<ApiResult> {
  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const prod = await db.product.findFirst({ where: { id: productId, store: { orgId: g.ctx.orgId } }, select: { id: true, title: true } });
  if (!prod) return { ok: false, error: "That product was not found." };
  await db.stoplossExemption.upsert({
    where: { orgId_productId: { orgId: g.ctx.orgId, productId } }, update: { note: note?.slice(0, 200) ?? null }, create: { orgId: g.ctx.orgId, productId, note: note?.slice(0, 200) ?? null },
  });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.exemption_added", entity: "product", entityId: productId, after: { title: prod.title } });
  refresh();
  return { ok: true };
}

export async function removeExemption(productId: string): Promise<ApiResult> {
  const g = await ctxFor(undefined, "MARKETER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const r = await db.stoplossExemption.deleteMany({ where: { orgId: g.ctx.orgId, productId } });
  if (r.count === 0) return { ok: false, error: "That product is not on the list." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.exemption_removed", entity: "product", entityId: productId });
  refresh();
  return { ok: true };
}

export async function searchProducts(query: string): Promise<ApiResult<{ items: ProductHit[] }>> {
  const g = await ctxFor(undefined, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { ok: true, items: [] };
  const rows = await db.product.findMany({ where: { store: { orgId: g.ctx.orgId }, title: { contains: q, mode: "insensitive" } }, take: 10, orderBy: { title: "asc" }, select: { id: true, title: true, imageUrl: true } });
  return { ok: true, items: rows };
}

/* ---------- Exclusion cap ---------- */

/** Set the "never exclude more than N% of the catalogue" limit on one rule, or on every product rule with ruleId "all". Admin only. */
export async function setExclusionCap(ruleId: string | "all", pct: number): Promise<ApiResult<{ updated: number }>> {
  const g = await ctxFor(undefined, "ADMIN");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  if (!Number.isFinite(pct) || pct < 1 || pct > 100) return { ok: false, error: "Enter a limit between 1% and 100%." };
  const where: Prisma.AutomationRuleWhereInput = ruleId === "all" ? { orgId: g.ctx.orgId, entityType: "PRODUCT" } : { id: ruleId, orgId: g.ctx.orgId, entityType: "PRODUCT" };
  const r = await db.automationRule.updateMany({ where, data: { exclusionCapPct: pct } });
  if (r.count === 0) return { ok: false, error: "No product rule found." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.cap_changed", entity: "rule", entityId: ruleId, after: { exclusionCapPct: pct } });
  refresh();
  return { ok: true, updated: r.count };
}

/** Numbers for the Stop Loss page header: how many products are out, the limit, pending approvals, estimated savings. */
export async function getStoplossSummary(orgId: string): Promise<ApiResult<{ summary: StoplossSummary }>> {
  const g = await ctxFor(orgId, "VIEWER");
  if (!g.ctx) return { ok: false, error: g.error ?? "No access." };
  const id = g.ctx.orgId;
  const [set, catalogSize, rules] = await Promise.all([
    db.productSet.findFirst({ where: { orgId: id, isSystemStoploss: true }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    db.product.count({ where: { store: { orgId: id }, status: "ACTIVE" } }),
    db.automationRule.findMany({ where: { orgId: id, entityType: "PRODUCT" }, select: { id: true, exclusionCapPct: true } }),
  ]);
  const members = set ? await db.productSetMember.findMany({ where: { productSetId: set.id }, include: { product: { select: { title: true } } }, take: 500 }) : [];
  const ruleIds = rules.map((r) => r.id);
  const [pendingCount, applied] = await Promise.all([
    db.ruleRun.count({ where: { ruleId: { in: ruleIds }, status: "PENDING_APPROVAL" } }),
    db.ruleRun.findMany({ where: { ruleId: { in: ruleIds }, status: "APPLIED", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, select: { snapshot: true } }),
  ]);
  const est = applied.reduce((s, r) => {
    const x = (r.snapshot ?? {}) as { productAction?: string; estSavedSpend?: number };
    return x.productAction === "EXCLUDE" && typeof x.estSavedSpend === "number" ? s + x.estSavedSpend : s;
  }, 0);
  const caps = rules.map((r) => capPctOf(r));
  return { ok: true, summary: {
    excludedCount: members.length, catalogSize, excludedPct: catalogSize > 0 ? Math.round((members.length / catalogSize) * 1000) / 10 : 0,
    capPct: caps.length ? Math.min(...caps) : DEFAULT_EXCLUSION_CAP_PCT, excluded: members.map((m) => ({ id: m.productId, title: m.product.title })), pendingCount,
    estSaved30d: Math.round(est),
  } };
}
