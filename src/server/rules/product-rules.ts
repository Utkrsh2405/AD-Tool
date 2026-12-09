/**
 * Product (stop-loss) rules. Reads ProductInsightDaily + stock, excludes / re-includes products by maintaining the
 * system ProductSet (isSystemStoploss = true), and pushes that set through the existing product-set push.
 * Nothing here is imported by client code.
 */
import type { AutomationRule, Prisma, RuleRun } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { emitNotification } from "@/server/notifications/emit";
import { pushSet } from "@/server/productsets/push";
import { formatInr } from "@/lib/format";
import { addDays } from "./conditions";
import { describeCondition, type Condition } from "@/lib/rules/catalogues";
import { evaluateCatalogueConditions, parseCatalogueConditions, type GDay } from "./catalogue-eval";
import {
  BLOCK_TEXT, DEFAULT_EXCLUSION_CAP_PCT, ExclusionCapError, assertWithinCap, parseExemptionIds, parseProductSettings,
  planExclusions, planReinclusions, type BlockReason, type PlannedProduct, type ProductInput,
} from "./product-eval";

export const STOPLOSS_SET_NAME = "Stoploss: excluded products";
export const STOPLOSS_GOOGLE_LABEL = { label: "custom_label_4", value: "stoploss_excluded" };
export const PRODUCT_APPROVAL_MAX_AGE_HOURS = 48;

export type ProductAction = "EXCLUDE" | "INCLUDE" | "ALERT";

export function productActionOf(actionType: string): ProductAction {
  return actionType === "PAUSE" ? "EXCLUDE" : actionType === "ENABLE" ? "INCLUDE" : "ALERT";
}

export function istDay(now: Date): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export interface ProductRunItem {
  productId: string;
  title: string;
  action: ProductAction;
  triggers: { text: string; actual: number | null }[];
  /** ESTIMATE of ad spend avoided over the next 7 days (recent daily spend x 7). */
  estSavedSpend: number;
  status?: string;
}

export interface ProductRunResult {
  dryRun: boolean;
  note: string;
  items: ProductRunItem[];
  blocked: { productId: string; title: string; reason: BlockReason; text: string }[];
  /** Estimated, never measured. */
  estSavedSpend: number;
  capPct: number;
  capHit: boolean;
  catalogSize: number;
  created: number;
  applied: number;
  pending: number;
}

interface ProductSnapshot {
  kind: "PRODUCT";
  productAction: ProductAction;
  productId: string;
  conditions: { text: string; actual: number | null }[];
  estSavedSpend: number;
  estimated: true;
  action: { type: string };
  entity: { level: "PRODUCT" };
}

export function capPctOf(rule: Pick<AutomationRule, "exclusionCapPct">): number {
  return rule.exclusionCapPct == null ? DEFAULT_EXCLUSION_CAP_PCT : Number(rule.exclusionCapPct);
}

async function exemptSet(orgId: string, rule: Pick<AutomationRule, "exemptions">, client: Pick<typeof db, "stoplossExemption"> = db): Promise<Set<string>> {
  const rows = await client.stoplossExemption.findMany({ where: { orgId }, select: { productId: true } });
  return new Set([...rows.map((r) => r.productId), ...parseExemptionIds(rule.exemptions)]);
}

type Tx = Prisma.TransactionClient;

/** Finds (or creates, inside the caller's transaction) the org's system exclusion set. */
export async function ensureSystemSet(tx: Tx, orgId: string): Promise<{ id: string }> {
  const found = await tx.productSet.findFirst({ where: { orgId, isSystemStoploss: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (found) return found;
  const catalogs = await tx.catalog.findMany({ where: { connection: { orgId } }, select: { id: true, platform: true } });
  return tx.productSet.create({
    data: {
      orgId, name: STOPLOSS_SET_NAME, description: "Products your Stop Loss rules keep out of ads. Managed by AdPilot.",
      status: "ACTIVE", ruleTree: { op: "AND", rules: [] } as unknown as Prisma.InputJsonValue,
      autoRefresh: false, // membership is maintained by rules, never by a refresh job
      priority: 1, isSystemStoploss: true,
      syncs: {
        create: catalogs.map((c) => ({
          catalogId: c.id,
          ...(c.platform === "GOOGLE" ? { googleCustomLabel: STOPLOSS_GOOGLE_LABEL.label, googleLabelValue: STOPLOSS_GOOGLE_LABEL.value } : {}),
        })),
      },
    },
    select: { id: true },
  });
}

interface Loaded { products: ProductInput[]; catalogSize: number; hasFreshInsights: boolean }

async function loadProducts(orgId: string, today: string): Promise<Loaded> {
  const prods = await db.product.findMany({ where: { store: { orgId }, status: "ACTIVE" }, select: { id: true, title: true, totalInventory: true } });
  const since = new Date(`${addDays(today, -31)}T00:00:00Z`);
  const rows = await db.productInsightDaily.findMany({
    where: { orgId, productId: { not: null }, date: { gte: since } },
    select: { productId: true, date: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true },
  });
  const byProduct = new Map<string, Map<string, GDay>>();
  let latest = "";
  for (const r of rows) {
    const date = r.date.toISOString().slice(0, 10);
    if (date > latest) latest = date;
    const m = byProduct.get(r.productId!) ?? new Map<string, GDay>();
    const d = m.get(date) ?? { date, spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0 };
    d.spend += Number(r.spend); d.impressions += r.impressions; d.clicks += r.clicks; d.purchases += r.purchases; d.purchaseValue += Number(r.purchaseValue);
    m.set(date, d);
    byProduct.set(r.productId!, m);
  }
  const products = prods.map((p) => ({ id: p.id, title: p.title, stock: p.totalInventory, days: [...(byProduct.get(p.id)?.values() ?? [])] }));
  // Fresh = some product data from the last 3 complete days. Stale data must never drive an exclusion.
  return { products, catalogSize: prods.length, hasFreshInsights: latest >= addDays(today, -3) };
}

const snapOf = (p: PlannedProduct, action: ProductAction): ProductSnapshot => ({
  kind: "PRODUCT", productAction: action, productId: p.productId, conditions: p.triggers,
  estSavedSpend: p.estSavedSpend, estimated: true, action: { type: action === "EXCLUDE" ? "PAUSE" : action === "INCLUDE" ? "ENABLE" : "NOTIFY_ONLY" }, entity: { level: "PRODUCT" },
});

/** Plans a product rule run. Reads only; never writes. Shared by dry-run and live run. */
async function plan(rule: AutomationRule, now: Date) {
  const today = istDay(now);
  const action = productActionOf(rule.actionType);
  const conds = parseCatalogueConditions("PRODUCT", rule.conditions);
  const settings = parseProductSettings(rule.scope);
  const capPct = capPctOf(rule);
  const empty = { today, action, capPct, settings, items: [] as ProductRunItem[], blocked: [] as ProductRunResult["blocked"], catalogSize: 0, capHit: false, estSavedSpend: 0, note: "" };
  if (conds.length === 0) return { ...empty, note: "This rule has no valid conditions yet." };
  const loaded = await loadProducts(rule.orgId, today);
  const windowed = conds.some((c) => c.windowDays);
  if (windowed && !loaded.hasFreshInsights) {
    return { ...empty, catalogSize: loaded.catalogSize, note: "Product ad data has not synced in the last few days, so nothing was checked. No product was changed." };
  }
  const set = await db.productSet.findFirst({ where: { orgId: rule.orgId, isSystemStoploss: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const members = set ? await db.productSetMember.findMany({ where: { productSetId: set.id }, select: { productId: true } }) : [];
  const alreadyExcluded = new Set(members.map((m) => m.productId));
  const exempt = await exemptSet(rule.orgId, rule);
  const since = new Date(now.getTime() - rule.cooldownHours * 3_600_000);
  const recent = await db.ruleRun.findMany({
    where: { ruleId: rule.id, status: { in: ["APPLIED", "PENDING_APPROVAL", "FAILED"] }, createdAt: { gte: since } },
    select: { entityExtId: true, status: true, snapshot: true },
  });
  const inCooldown = new Set(recent.map((r) => r.entityExtId));
  const reserved = recent.filter((r) => r.status === "PENDING_APPROVAL" && (r.snapshot as { productAction?: string } | null)?.productAction === "EXCLUDE").length;
  const items: ProductRunItem[] = [];
  const blocked: ProductRunResult["blocked"] = [];
  let capHit = false;
  let est = 0;

  if (action === "INCLUDE") {
    // Put back members whose conditions now hold (for example "stock is above 0").
    const cand = loaded.products.filter((p) => alreadyExcluded.has(p.id) && !inCooldown.has(p.id));
    for (const p of cand) {
      const r = evaluateCatalogueConditions("PRODUCT", conds, p.days, { stock: p.stock }, today);
      if (r.pass) items.push({ productId: p.id, title: p.title, action: "INCLUDE", estSavedSpend: 0, triggers: r.results.map((x) => ({ text: describeCondition("PRODUCT", x.condition as Condition), actual: x.value })) });
    }
  } else {
    const res = planExclusions({
      products: loaded.products, conditions: conds, settings, today, exempt,
      alreadyExcluded: action === "ALERT" ? new Set() : alreadyExcluded, inCooldown, catalogSize: loaded.catalogSize, reserved, capPct: action === "ALERT" ? 100 : capPct,
    });
    for (const x of res.toExclude) items.push({ ...x, action });
    for (const b of res.blocked) blocked.push({ ...b, text: BLOCK_TEXT[b.reason] });
    capHit = res.capHit;
    est = res.estSavedSpend;
    if (action === "EXCLUDE" && settings.autoReinclude && members.length > 0) {
      const mine = await db.ruleRun.findMany({
        where: { ruleId: rule.id, status: "APPLIED" }, orderBy: { createdAt: "desc" }, select: { entityExtId: true, snapshot: true },
      });
      const latest = new Map<string, string | undefined>();
      for (const r of mine) if (!latest.has(r.entityExtId)) latest.set(r.entityExtId, (r.snapshot as { productAction?: string } | null)?.productAction);
      const cand = loaded.products.filter((p) => alreadyExcluded.has(p.id) && latest.get(p.id) === "EXCLUDE");
      for (const p of planReinclusions({ candidates: cand, conditions: conds, today, inCooldown })) items.push({ ...p, action: "INCLUDE" });
    }
  }
  return { today, action, capPct, settings, items, blocked, catalogSize: loaded.catalogSize, capHit, estSavedSpend: est, note: "" };
}

export function summariseNote(r: Pick<ProductRunResult, "items" | "estSavedSpend" | "capHit" | "capPct" | "dryRun" | "catalogSize">): string {
  const ex = r.items.filter((i) => i.action === "EXCLUDE").length;
  const inc = r.items.filter((i) => i.action === "INCLUDE").length;
  const al = r.items.filter((i) => i.action === "ALERT").length;
  const parts: string[] = [];
  if (ex) parts.push(`${ex} product${ex > 1 ? "s" : ""} to exclude`);
  if (inc) parts.push(`${inc} to put back`);
  if (al) parts.push(`${al} to flag`);
  let s = parts.length ? (r.dryRun ? `This rule would act on: ${parts.join(", ")}.` : `Found: ${parts.join(", ")}.`) : "Nothing matches right now.";
  if (ex && r.estSavedSpend > 0) s += ` Estimated ad spend saved: about ${formatInr(r.estSavedSpend)} over the next 7 days (an estimate from recent daily spend, not a promise).`;
  if (r.capHit) s += ` Some products were left out so no more than ${r.capPct}% of your catalogue is excluded.`;
  if (r.dryRun) s += " Nothing has been changed.";
  return s;
}

/** Dry run: lists what would happen and the estimated saved spend. No writes of any kind. */
export async function dryRunProductRule(rule: AutomationRule, now = new Date()): Promise<ProductRunResult> {
  const p = await plan(rule, now);
  const out: ProductRunResult = {
    dryRun: true, note: "", items: p.items, blocked: p.blocked, estSavedSpend: p.estSavedSpend, capPct: p.capPct, capHit: p.capHit,
    catalogSize: p.catalogSize, created: 0, applied: 0, pending: 0,
  };
  out.note = p.note || summariseNote(out);
  return out;
}

/** Live run: writes RuleRun rows; applies immediately only when the rule does not require approval. */
export async function runProductRule(rule: AutomationRule, opts: { now?: Date; userId?: string | null } = {}): Promise<ProductRunResult> {
  const now = opts.now ?? new Date();
  const p = await plan(rule, now);
  const out: ProductRunResult = {
    dryRun: false, note: "", items: p.items, blocked: p.blocked, estSavedSpend: p.estSavedSpend, capPct: p.capPct, capHit: p.capHit,
    catalogSize: p.catalogSize, created: 0, applied: 0, pending: 0,
  };
  if (p.note) { out.note = p.note; return out; }

  const immediate = !rule.requireApproval || p.action === "ALERT";
  const created: RuleRun[] = [];
  for (const it of p.items) {
    const snap = snapOf(it, it.action);
    created.push(await db.ruleRun.create({
      data: {
        ruleId: rule.id, entityExtId: it.productId, entityName: it.title, status: "PENDING_APPROVAL",
        snapshot: snap as unknown as Prisma.InputJsonValue, message: "Waiting for approval",
      },
    }));
  }
  out.created = created.length;
  // Show products the exclusion limit left out (at most one SKIPPED row per product per day, so the log stays readable).
  const capped = p.blocked.filter((b) => b.reason === "cap");
  if (capped.length) {
    const dayAgo = new Date(now.getTime() - 24 * 3_600_000);
    const seen = await db.ruleRun.findMany({ where: { ruleId: rule.id, status: "SKIPPED", createdAt: { gte: dayAgo }, entityExtId: { in: capped.map((c) => c.productId) } }, select: { entityExtId: true } });
    const seenIds = new Set(seen.map((s) => s.entityExtId));
    for (const c of capped.filter((x) => !seenIds.has(x.productId))) {
      await db.ruleRun.create({ data: { ruleId: rule.id, entityExtId: c.productId, entityName: c.title, status: "SKIPPED", message: `Skipped: ${c.text}.`, snapshot: { kind: "PRODUCT", productAction: p.action, productId: c.productId, conditions: [], estimated: true } as unknown as Prisma.InputJsonValue } });
    }
  }
  if (immediate && created.length) {
    const res = await applyProductRuns(rule, created, opts.userId ?? null);
    out.applied = res.filter((r) => r.status === "APPLIED").length;
    out.pending = 0;
    out.items = out.items.map((i) => ({ ...i, status: res.find((r) => r.productId === i.productId)?.status }));
  } else {
    out.pending = created.length;
  }
  await db.automationRule.update({ where: { id: rule.id }, data: { lastRunAt: now } });
  out.note = summariseNote(out);
  if (out.pending > 0) {
    await emitNotification({
      orgId: rule.orgId, type: "ALERT", entityType: "CATALOG", entityId: rule.id,
      title: `${out.pending} product${out.pending > 1 ? "s" : ""} waiting for your OK`,
      body: `"${rule.name}" suggests ${p.action === "INCLUDE" ? "putting back" : "excluding"} ${out.pending} product${out.pending > 1 ? "s" : ""} from ads. Review and approve in Stop Loss.`,
      dedupeKey: `stoploss:pending:${rule.id}:${istDay(now)}`,
    });
  } else if (out.applied > 0 && p.action !== "ALERT") {
    await emitNotification({
      orgId: rule.orgId, type: "ACTIVITY", entityType: "CATALOG", entityId: rule.id,
      title: `${out.applied} product${out.applied > 1 ? "s" : ""} ${p.action === "INCLUDE" ? "put back into" : "kept out of"} ads`,
      body: `"${rule.name}" ran. ${p.action === "EXCLUDE" && p.estSavedSpend > 0 ? `Estimated spend saved: about ${formatInr(p.estSavedSpend)} over 7 days (an estimate).` : ""}`.trim(),
      dedupeKey: `stoploss:applied:${rule.id}:${istDay(now)}`,
    });
  } else if (p.action === "ALERT" && out.applied > 0) {
    await emitNotification({
      orgId: rule.orgId, type: "WARNING", entityType: "CATALOG", entityId: rule.id,
      title: `${out.applied} product${out.applied > 1 ? "s" : ""} flagged by "${rule.name}"`, body: "No changes were made.",
      dedupeKey: `stoploss:alert:${rule.id}:${istDay(now)}`,
    });
  }
  return out;
}

export interface AppliedRun { runId: string; productId: string; status: "APPLIED" | "FAILED" | "SKIPPED"; message: string }

/** Applies product runs (auto-approved, or approved by a person). Cap + exemptions are re-checked inside the transaction. Never throws. */
export async function applyProductRuns(rule: AutomationRule, runs: RuleRun[], userId: string | null): Promise<AppliedRun[]> {
  const results: AppliedRun[] = [];
  const finish = async (run: RuleRun, status: AppliedRun["status"], message: string) => {
    await db.ruleRun.update({ where: { id: run.id }, data: { status, message, appliedAt: status === "APPLIED" ? new Date() : null } });
    results.push({ runId: run.id, productId: run.entityExtId, status, message });
  };
  const actionOf = (r: RuleRun) => (r.snapshot as unknown as ProductSnapshot | null)?.productAction;
  const alerts = runs.filter((r) => actionOf(r) === "ALERT");
  const excl = runs.filter((r) => actionOf(r) === "EXCLUDE");
  const incl = runs.filter((r) => actionOf(r) === "INCLUDE");
  const unknown = runs.filter((r) => !["ALERT", "EXCLUDE", "INCLUDE"].includes(actionOf(r) as string));
  for (const r of unknown) await finish(r, "FAILED", "Missing details for this action.");

  for (const r of alerts) {
    await logAudit({ orgId: rule.orgId, userId, action: "rule.applied", entity: "rule", entityId: rule.id, after: { productId: r.entityExtId, action: "NOTIFY_ONLY" } });
    await finish(r, "APPLIED", "Flagged. No changes were made to your ads.");
  }

  let touchedSetId: string | null = null;
  if (excl.length) {
    try {
      const out = await db.$transaction(async (tx) => {
        const exempt = await exemptSet(rule.orgId, rule, tx as unknown as typeof db);
        const set = await ensureSystemSet(tx, rule.orgId);
        const catalogSize = await tx.product.count({ where: { store: { orgId: rule.orgId }, status: "ACTIVE" } });
        const current = await tx.productSetMember.findMany({ where: { productSetId: set.id }, select: { productId: true } });
        const have = new Set(current.map((c) => c.productId));
        const ok: RuleRun[] = [];
        const skipped: { run: RuleRun; msg: string }[] = [];
        for (const r of excl) {
          if (exempt.has(r.entityExtId)) skipped.push({ run: r, msg: "Skipped: this product is on your never-exclude list." });
          else if (have.has(r.entityExtId)) skipped.push({ run: r, msg: "Skipped: already excluded." });
          else ok.push(r);
        }
        // The hard guarantee: the excluded share of the catalogue can never pass the limit.
        assertWithinCap({ catalogSize, currentlyExcluded: have.size, adding: ok.length, capPct: capPctOf(rule) });
        if (ok.length) {
          await tx.productSetMember.createMany({ data: ok.map((r) => ({ productSetId: set.id, productId: r.entityExtId })), skipDuplicates: true });
          await tx.productSet.update({ where: { id: set.id }, data: { memberCount: have.size + ok.length, lastEvaluatedAt: new Date() } });
        }
        return { setId: set.id, ok, skipped };
      }, { timeout: 30_000, maxWait: 10_000 });
      touchedSetId = out.setId;
      for (const s of out.skipped) await finish(s.run, "SKIPPED", s.msg);
      for (const r of out.ok) {
        const est = (r.snapshot as unknown as ProductSnapshot).estSavedSpend ?? 0;
        await logAudit({ orgId: rule.orgId, userId, action: "stoploss.excluded", entity: "product", entityId: r.entityExtId, after: { ruleId: rule.id, estSavedSpend: est, estimated: true } });
        await finish(r, "APPLIED", "Excluded from ads. Estimated spend saved is shown as an estimate.");
      }
    } catch (e) {
      if (e instanceof ExclusionCapError) {
        for (const r of excl) await finish(r, "SKIPPED", `Skipped for safety: ${e.message}`);
      } else {
        console.error("[rules] product exclude failed", e instanceof Error ? e.message : "unknown");
        for (const r of excl) await finish(r, "FAILED", "Something went wrong. No product was excluded.");
      }
    }
  }

  if (incl.length) {
    try {
      const setId = await db.$transaction(async (tx) => {
        const set = await ensureSystemSet(tx, rule.orgId);
        await tx.productSetMember.deleteMany({ where: { productSetId: set.id, productId: { in: incl.map((r) => r.entityExtId) } } });
        const left = await tx.productSetMember.count({ where: { productSetId: set.id } });
        await tx.productSet.update({ where: { id: set.id }, data: { memberCount: left, lastEvaluatedAt: new Date() } });
        return set.id;
      });
      touchedSetId = setId;
      for (const r of incl) {
        await logAudit({ orgId: rule.orgId, userId, action: "stoploss.included", entity: "product", entityId: r.entityExtId, after: { ruleId: rule.id } });
        await finish(r, "APPLIED", "Put back into ads.");
      }
    } catch (e) {
      console.error("[rules] product include failed", e instanceof Error ? e.message : "unknown");
      for (const r of incl) await finish(r, "FAILED", "Something went wrong. No product was changed.");
    }
  }

  if (touchedSetId) {
    try {
      const pushed = await pushSet(touchedSetId, { force: true }); // demo catalogs are simulated inside pushSet
      const bad = pushed.filter((x) => x.status === "FAILED" || x.status === "RATE_LIMITED");
      if (bad.length) {
        for (const r of results.filter((x) => x.status === "APPLIED" && x.productId)) {
          await db.ruleRun.update({ where: { id: r.runId }, data: { message: `${r.message} The ${bad.map((b) => b.platform === "META" ? "Meta" : "Google").join(" and ")} catalogue update will be retried.` } });
        }
      }
    } catch (e) {
      console.error("[rules] stoploss push failed", e instanceof Error ? e.message : "unknown");
    }
  }
  return results;
}

/** Called for approvals and auto-apply from the shared executeRun. Never throws. */
export async function executeProductRun(rule: AutomationRule, run: RuleRun, userId: string | null): Promise<{ status: "APPLIED" | "FAILED" | "SKIPPED"; message: string }> {
  try {
    if (userId !== null && Date.now() - run.createdAt.getTime() > PRODUCT_APPROVAL_MAX_AGE_HOURS * 3_600_000) {
      await db.ruleRun.update({ where: { id: run.id }, data: { status: "SKIPPED", message: "Skipped: this suggestion is more than 48 hours old. It will be re-checked on the next run." } });
      return { status: "SKIPPED", message: "Skipped: this suggestion is more than 48 hours old. It will be re-checked on the next run." };
    }
    const [r] = await applyProductRuns(rule, [run], userId);
    return r ? { status: r.status, message: r.message } : { status: "FAILED", message: "Nothing was changed." };
  } catch {
    return { status: "FAILED", message: "Something went wrong. Nothing was changed." };
  }
}
