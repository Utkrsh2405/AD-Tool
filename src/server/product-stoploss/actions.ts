"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { emitNotification } from "@/server/notifications/emit";
import { orgHasDemoData } from "@/server/demo/guard";
import { pushSet } from "@/server/productsets/push";
import { executeRun } from "@/server/rules/evaluate";
import { parseExemptionIds } from "@/server/rules/product-eval";
import { advertisedCount, applyExclusion, ensureSystemSet, planRule, removeFromSet, setCapPct, snapshotOf, type PlanStatus } from "./core";
import { loadLog } from "./queries";
import { describeRule, parseConfig, runLogCsv, validateConfig, type StoplossConfig } from "./pure";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const PATH = "/product-intelligence/stoploss";
const DEMO_NOTE = "Demo mode: nothing was sent to your ad accounts.";
const APPROVAL_MAX_AGE_HOURS = 48;

/** Sends the changed set to the ad platforms. Returns a plain-English warning when something did not go through. */
async function syncToPlatforms(setId: string): Promise<string | null> {
  try {
    const res = await pushSet(setId, { force: true });
    const failed = res.filter((r) => r.status === "FAILED" || r.status === "RATE_LIMITED");
    return failed.length ? `Saved here, but ${failed.map((f) => (f.platform === "META" ? "Meta" : "Google")).join(" and ")} did not update yet. It will retry; check Product sets for status.` : null;
  } catch {
    return "Saved here, but your ad platforms did not update yet. It will retry.";
  }
}

const condSchema = z.object({
  metric: z.enum(["spend", "roas", "revenue", "websiteRevenue", "orders", "stock"]),
  op: z.enum(["gt", "gte", "lt", "lte"]),
  value: z.number().finite().min(0).max(1e9),
  windowDays: z.number().int().min(1).max(30),
});
const ruleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Give the rule a name").max(80),
  exclude: z.array(condSchema).max(5),
  keep: z.array(condSchema).max(5),
  requireApproval: z.boolean(),
  /** Required (typed "NO APPROVAL") when turning approval off. */
  confirmText: z.string().optional(),
});
export type StoplossRuleInput = z.infer<typeof ruleSchema>;

const need = async (min: "MARKETER" | "ADMIN") => {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? { ctx } : { ctx, err: min === "ADMIN" ? "Only an Admin can do this." : "You need Marketer access to change stoploss." };
};

export async function saveStoplossRule(raw: unknown): Promise<Result<{ id: string }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const { ctx } = g;
  const p = ruleSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check the form." };
  const r = p.data;
  const cfg: StoplossConfig = { kind: "stoploss", action: "EXCLUDE", exclude: r.exclude, keep: r.keep };
  const bad = validateConfig(cfg);
  if (bad) return { ok: false, error: bad };
  const existing = r.id ? await db.automationRule.findFirst({ where: { id: r.id, orgId: ctx.orgId, entityType: "PRODUCT" } }) : null;
  if (r.id && !existing) return { ok: false, error: "That rule no longer exists." };
  if ((!r.requireApproval || existing?.requireApproval === false) && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can create or edit rules that remove products without asking." };
  if (!r.requireApproval && existing?.requireApproval !== false && r.confirmText?.trim().toUpperCase() !== "NO APPROVAL") {
    return { ok: false, error: 'To remove products without asking first, type "NO APPROVAL" to confirm.' };
  }
  const set = await ensureSystemSet(ctx.orgId);
  const data = {
    name: r.name, platform: null, entityType: "PRODUCT" as const, scope: { level: "PRODUCT", stoploss: true, ...(existing && (existing.scope as { demo?: boolean })?.demo ? { demo: true } : {}) } as Prisma.InputJsonValue,
    conditions: cfg as unknown as Prisma.InputJsonValue, actionType: "NOTIFY_ONLY" as const, requireApproval: r.requireApproval, exclusionCapPct: set.capPct,
  };
  const saved = existing
    ? await db.automationRule.update({ where: { id: existing.id }, data })
    : await db.automationRule.create({ data: { ...data, orgId: ctx.orgId, isEnabled: true, cooldownHours: 24 } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: existing ? "stoploss.rule.updated" : "stoploss.rule.created", entity: "rule", entityId: saved.id,
    after: { name: saved.name, requireApproval: saved.requireApproval, summary: describeRule(cfg).replaceAll("₹", "Rs ") } as Prisma.InputJsonValue, // WIN1252 databases cannot store the rupee sign; logAudit swallows that error
  });
  revalidatePath(PATH);
  return { ok: true, id: saved.id };
}

export async function toggleStoplossRule(id: string, enabled: boolean): Promise<Result> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const rule = await db.automationRule.findFirst({ where: { id, orgId: g.ctx.orgId, entityType: "PRODUCT" } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (enabled && !rule.requireApproval && !hasRole(g.ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can switch on a rule that acts without approval." };
  await db.automationRule.update({ where: { id }, data: { isEnabled: enabled } });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: enabled ? "stoploss.rule.enabled" : "stoploss.rule.disabled", entity: "rule", entityId: id });
  revalidatePath(PATH);
  return { ok: true };
}

/** The copy always starts switched off and always asks for approval. */
export async function duplicateStoplossRule(id: string): Promise<Result<{ id: string }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const rule = await db.automationRule.findFirst({ where: { id, orgId: g.ctx.orgId, entityType: "PRODUCT" } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  const copy = await db.automationRule.create({
    data: {
      orgId: g.ctx.orgId, name: `${rule.name} (copy)`.slice(0, 80), entityType: "PRODUCT", scope: { level: "PRODUCT", stoploss: true }, conditions: rule.conditions as Prisma.InputJsonValue,
      actionType: "NOTIFY_ONLY", requireApproval: true, isEnabled: false, cooldownHours: rule.cooldownHours, exclusionCapPct: rule.exclusionCapPct,
    },
  });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.rule.duplicated", entity: "rule", entityId: copy.id, before: { from: id } as Prisma.InputJsonValue });
  revalidatePath(PATH);
  return { ok: true, id: copy.id };
}

export async function deleteStoplossRule(id: string): Promise<Result> {
  const g = await need("ADMIN");
  if (g.err) return { ok: false, error: g.err };
  const rule = await db.automationRule.findFirst({ where: { id, orgId: g.ctx.orgId, entityType: "PRODUCT" } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  await db.automationRule.delete({ where: { id } });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.rule.deleted", entity: "rule", entityId: id, before: { name: rule.name } as Prisma.InputJsonValue });
  revalidatePath(PATH);
  return { ok: true };
}

export async function setExclusionCap(pct: number): Promise<Result> {
  const g = await need("ADMIN");
  if (g.err) return { ok: false, error: "Only an Admin can change the exclusion cap." };
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { ok: false, error: "Enter a percentage between 0 and 100." };
  const before = (await ensureSystemSet(g.ctx.orgId)).capPct;
  await setCapPct(g.ctx.orgId, Math.round(pct * 10) / 10);
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.cap.updated", entity: "productSet", before: { capPct: before }, after: { capPct: pct } });
  revalidatePath(PATH);
  return { ok: true };
}

export interface PreviewItem { productId: string; title: string; status: PlanStatus; why: string; spend7d: number; savedEstimate: number }
export interface Preview { checked: number; items: PreviewItem[]; wouldRemove: number; totalSaved: number; cap: number; excludedNow: number; note: string }

function toPreview(plan: Awaited<ReturnType<typeof planRule>>): Preview {
  const items: PreviewItem[] = plan.items.map((i) => ({
    productId: i.productId, title: i.title, status: i.status, spend7d: Math.round(i.ev.spend7d), savedEstimate: i.ev.savedEstimate,
    why: i.status === "KEPT_BY_RULE" ? `Protected: ${i.ev.keptBy}` : i.ev.reasons.join(" and "),
  }));
  const rm = items.filter((i) => i.status === "WOULD_EXCLUDE");
  const totalSaved = rm.reduce((s, i) => s + i.savedEstimate, 0);
  const note = rm.length === 0
    ? `Nothing to remove right now (${plan.checked} products checked). Nothing was changed.`
    : `This rule would remove ${rm.length} product${rm.length > 1 ? "s" : ""}. Nothing has been changed.`;
  return { checked: plan.checked, items, wouldRemove: rm.length, totalSaved, cap: plan.cap, excludedNow: plan.excludedNow, note };
}

/** Dry run. Works for a saved rule (ruleId) or an unsaved draft. Writes nothing. */
export async function previewStoplossRule(input: { ruleId?: string; exclude?: unknown; keep?: unknown }): Promise<Result<{ preview: Preview }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  let cfg: StoplossConfig;
  if (input.ruleId) {
    const rule = await db.automationRule.findFirst({ where: { id: input.ruleId, orgId: g.ctx.orgId, entityType: "PRODUCT" } });
    if (!rule) return { ok: false, error: "That rule no longer exists." };
    cfg = parseConfig(rule.conditions);
  } else {
    cfg = parseConfig({ exclude: input.exclude, keep: input.keep });
  }
  const bad = validateConfig(cfg);
  if (bad) return { ok: false, error: bad };
  return { ok: true, preview: toPreview(await planRule(g.ctx.orgId, cfg, { ruleId: input.ruleId })) };
}

/** Live run: queues approvals (default) or removes products straight away when the rule has approval switched off. */
export async function runStoplossRule(ruleId: string): Promise<Result<{ queued: number; removed: number; skipped: number; message: string }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const { ctx } = g;
  const rule = await db.automationRule.findFirst({ where: { id: ruleId, orgId: ctx.orgId, entityType: "PRODUCT" } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (!rule.isEnabled) return { ok: false, error: "Turn the rule on before running it." };
  if (!rule.requireApproval && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can run a rule that removes products without asking." };
  const cfg = parseConfig(rule.conditions);
  const plan = await planRule(ctx.orgId, cfg, { ruleId });
  const set = await ensureSystemSet(ctx.orgId);
  const advertised = await advertisedCount(ctx.orgId);
  let queued = 0, removed = 0, skipped = 0;
  for (const item of plan.items) {
    if (item.status !== "WOULD_EXCLUDE" && item.status !== "OVER_CAP") continue;
    const base = { ruleId, entityExtId: item.productId, entityName: item.title };
    if (item.status === "OVER_CAP") {
      await db.ruleRun.create({ data: { ...base, status: "SKIPPED", snapshot: await snapshotOf(item), message: `Skipped: the exclusion cap of ${plan.capPct}% (${plan.cap} products) is reached.` } });
      skipped++; continue;
    }
    if (rule.requireApproval) {
      await db.ruleRun.create({ data: { ...base, status: "PENDING_APPROVAL", snapshot: await snapshotOf(item), message: "Waiting for approval" } });
      queued++; continue;
    }
    const run = await db.ruleRun.create({ data: { ...base, status: "PENDING_APPROVAL", snapshot: await snapshotOf(item), message: "Applying", approvedById: ctx.userId } });
    const res = await applyExclusion(ctx.orgId, set.id, item.productId, { capPct: set.capPct, advertised });
    if (res.ok) {
      await db.ruleRun.update({ where: { id: run.id }, data: { status: "APPLIED", appliedAt: new Date(), message: "Removed from your ads (no approval needed for this rule)" } });
      await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "stoploss.excluded", entity: "product", entityId: item.productId, after: { rule: rule.name, auto: true } as Prisma.InputJsonValue });
      removed++;
    } else {
      await db.ruleRun.update({ where: { id: run.id }, data: { status: "SKIPPED", message: `Skipped: ${res.reason === "cap" ? "exclusion cap reached" : res.reason === "exempt" ? "product is on the never-remove list" : "already removed"}` } });
      skipped++;
    }
  }
  let pushWarn: string | null = null;
  if (removed > 0) pushWarn = await syncToPlatforms(set.id);
  if (queued + removed + skipped === 0) {
    await db.ruleRun.create({ data: { ruleId, entityExtId: "-", entityName: "No products", status: "EVALUATED_NO_MATCH", message: `Checked ${plan.checked} products. Nothing matched.`, snapshot: { kind: "stoploss" } } });
  }
  await db.automationRule.update({ where: { id: ruleId }, data: { lastRunAt: new Date() } });
  if (queued > 0) {
    await emitNotification({
      orgId: ctx.orgId, type: "ACTIVITY", entityType: "CATALOG", title: `${queued} product${queued > 1 ? "s" : ""} waiting for your approval`,
      body: `Rule "${rule.name}" found products to remove from your ads. Nothing changes until you approve.`, dedupeKey: `stoploss:${ruleId}:${new Date().toISOString().slice(0, 13)}`,
    }).catch(() => undefined);
  }
  const demo = await orgHasDemoData(ctx.orgId);
  const message = [
    queued ? `${queued} waiting for your approval.` : "", removed ? `${removed} removed.` : "", skipped ? `${skipped} skipped.` : "",
    !queued && !removed && !skipped ? "Nothing to remove right now." : "", pushWarn ?? "", demo ? DEMO_NOTE : "",
  ].filter(Boolean).join(" ");
  revalidatePath(PATH);
  return { ok: true, queued, removed, skipped, message };
}

export async function approveExclusion(runId: string): Promise<Result<{ message: string }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const { ctx } = g;
  const run = await db.ruleRun.findFirst({ where: { id: runId, rule: { orgId: ctx.orgId, entityType: "PRODUCT" } }, include: { rule: true } });
  if (!run) return { ok: false, error: "That item no longer exists." };
  const snap = (run.snapshot ?? {}) as { kind?: unknown; productAction?: unknown };
  if (snap.kind === "PRODUCT") {
    // Made by the Rules engine: it may mean put back or alert only. Let the engine apply exactly what was proposed.
    if (!run.rule.isEnabled) return { ok: false, error: "This rule is switched off. Turn it on from the Rules page first." };
    const claimed = await db.ruleRun.updateMany({ where: { id: runId, status: "PENDING_APPROVAL", approvedById: null }, data: { approvedById: ctx.userId } });
    if (claimed.count === 0) return { ok: false, error: "This was already handled." };
    const r = await executeRun(run.rule, { ...run, approvedById: ctx.userId }, ctx.userId);
    revalidatePath(PATH);
    return r.status === "APPLIED" ? { ok: true, message: r.message } : { ok: false, error: r.message };
  }
  if (!run.rule.isEnabled) return { ok: false, error: "This rule is switched off. Turn it on before approving." };
  if (parseExemptionIds(run.rule.exemptions).includes(run.entityExtId)) return { ok: false, error: "This product is on the rule's never-remove list." };
  // Atomic claim so a double-click or two people cannot apply it twice.
  const claim = await db.ruleRun.updateMany({ where: { id: runId, status: "PENDING_APPROVAL", approvedById: null }, data: { approvedById: ctx.userId } });
  if (claim.count === 0) return { ok: false, error: "This was already handled." };
  const skip = async (message: string): Promise<Result<{ message: string }>> => {
    await db.ruleRun.update({ where: { id: runId }, data: { status: "SKIPPED", message: `Skipped: ${message}` } });
    revalidatePath(PATH);
    return { ok: false, error: `Not removed: ${message}${message.endsWith(".") ? "" : "."}` };
  };
  if (Date.now() - run.createdAt.getTime() > APPROVAL_MAX_AGE_HOURS * 3_600_000) return skip("this request is more than 2 days old. Run the rule again to get fresh numbers.");
  const set = await ensureSystemSet(ctx.orgId);
  const res = await applyExclusion(ctx.orgId, set.id, run.entityExtId, { capPct: set.capPct, advertised: await advertisedCount(ctx.orgId) });
  if (!res.ok) return skip(res.reason === "cap" ? "the exclusion cap is reached" : res.reason === "exempt" ? "this product is on your never-remove list" : "this product is already removed");
  const demo = await orgHasDemoData(ctx.orgId);
  const warn = await syncToPlatforms(set.id);
  const message = `Removed ${run.entityName ?? "product"} from your ads.${warn ? ` ${warn}` : ""}${demo ? ` ${DEMO_NOTE}` : ""}`;
  await db.ruleRun.update({ where: { id: runId }, data: { status: "APPLIED", appliedAt: new Date(), message } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "stoploss.excluded", entity: "product", entityId: run.entityExtId, after: { rule: run.rule.name, approvedBy: ctx.userId } as Prisma.InputJsonValue });
  revalidatePath(PATH);
  return { ok: true, message };
}

export async function dismissExclusion(runId: string): Promise<Result> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const res = await db.ruleRun.updateMany({
    where: { id: runId, status: "PENDING_APPROVAL", approvedById: null, rule: { orgId: g.ctx.orgId, entityType: "PRODUCT" } },
    data: { status: "SKIPPED", message: "Dismissed by you. Nothing was changed.", approvedById: g.ctx.userId },
  });
  if (res.count === 0) return { ok: false, error: "This was already handled." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.dismissed", entity: "ruleRun", entityId: runId });
  revalidatePath(PATH);
  return { ok: true };
}

async function ownProduct(orgId: string, productId: string) {
  return db.product.findFirst({ where: { id: productId, store: { orgId } }, select: { id: true, title: true } });
}

/** Manual remove from ads. A person clicking is the approval, but exemptions are still respected and it is audited. */
export async function excludeProductManually(productId: string): Promise<Result<{ message: string }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const p = await ownProduct(g.ctx.orgId, productId);
  if (!p) return { ok: false, error: "That product was not found." };
  const set = await ensureSystemSet(g.ctx.orgId);
  const res = await applyExclusion(g.ctx.orgId, set.id, p.id, { capPct: null, advertised: 0 });
  if (!res.ok) return { ok: false, error: res.reason === "exempt" ? "This product is on your never-remove list. Take it off that list first." : "This product is already removed from your ads." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.manual_exclude", entity: "product", entityId: p.id, after: { title: p.title } });
  const warn = await syncToPlatforms(set.id);
  revalidatePath(PATH);
  return { ok: true, message: `${p.title} will be left out of your ads.${warn ? ` ${warn}` : ""}${(await orgHasDemoData(g.ctx.orgId)) ? ` ${DEMO_NOTE}` : ""}` };
}

export async function includeProduct(productId: string): Promise<Result> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const set = await ensureSystemSet(g.ctx.orgId);
  if (!(await ownProduct(g.ctx.orgId, productId))) return { ok: false, error: "That product was not found." };
  const done = await removeFromSet(set.id, productId);
  if (!done) return { ok: false, error: "This product was not removed." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.manual_include", entity: "product", entityId: productId });
  const warn = await syncToPlatforms(set.id);
  revalidatePath(PATH);
  return warn ? { ok: false, error: warn } : { ok: true };
}

export async function addExemption(productId: string, note?: string): Promise<Result<{ wasExcluded: boolean }>> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const p = await ownProduct(g.ctx.orgId, productId);
  if (!p) return { ok: false, error: "That product was not found." };
  const n = (note ?? "").trim().slice(0, 200) || null;
  await db.stoplossExemption.upsert({ where: { orgId_productId: { orgId: g.ctx.orgId, productId } }, create: { orgId: g.ctx.orgId, productId, note: n }, update: { note: n } });
  const set = await ensureSystemSet(g.ctx.orgId);
  const wasExcluded = !!(await db.productSetMember.findUnique({ where: { productSetId_productId: { productSetId: set.id, productId } }, select: { productId: true } }));
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.exemption.added", entity: "product", entityId: productId, after: { note: n } });
  revalidatePath(PATH);
  return { ok: true, wasExcluded };
}

export async function removeExemption(productId: string): Promise<Result> {
  const g = await need("MARKETER");
  if (g.err) return { ok: false, error: g.err };
  const r = await db.stoplossExemption.deleteMany({ where: { orgId: g.ctx.orgId, productId } });
  if (r.count === 0) return { ok: false, error: "That product is not on the list." };
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "stoploss.exemption.removed", entity: "product", entityId: productId });
  revalidatePath(PATH);
  return { ok: true };
}

export async function searchStoplossProducts(q: string): Promise<{ id: string; title: string }[]> {
  const ctx = await requireOrgContext();
  const s = q.trim().slice(0, 60);
  if (s.length < 2) return [];
  return db.product.findMany({ where: { store: { orgId: ctx.orgId }, status: "ACTIVE", title: { contains: s, mode: "insensitive" } }, select: { id: true, title: true }, orderBy: { units30d: "desc" }, take: 8 });
}

/** Run log as CSV (all product rules, or one rule). The browser turns it into a download. */
export async function exportStoplossLog(ruleId?: string): Promise<Result<{ csv: string; filename: string }>> {
  const ctx = await requireOrgContext();
  const rows = await loadLog(ctx.orgId, ruleId);
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return { ok: true, csv: runLogCsv(rows), filename: `stoploss-run-log-${day}.csv` };
}

export async function ruleHistory(ruleId: string): Promise<Result<{ rows: { id: string; productName: string; status: string; message: string | null; createdAt: string; savedEstimate: number | null }[] }>> {
  const ctx = await requireOrgContext();
  const runs = await db.ruleRun.findMany({ where: { ruleId, rule: { orgId: ctx.orgId, entityType: "PRODUCT" } }, orderBy: { createdAt: "desc" }, take: 100 });
  return {
    ok: true,
    rows: runs.map((r) => {
      const s = (r.snapshot ?? {}) as { savedEstimate?: unknown };
      return { id: r.id, productName: r.entityName ?? "", status: r.status, message: r.message, createdAt: r.createdAt.toISOString(), savedEstimate: typeof s.savedEstimate === "number" ? s.savedEstimate : null };
    }),
  };
}
