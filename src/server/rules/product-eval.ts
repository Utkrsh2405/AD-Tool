/** Pure planning for product (stop-loss) rules. No db / network imports so every safety rule is unit-testable. */
import type { Condition } from "@/lib/rules/catalogues";
import { describeCondition } from "@/lib/rules/catalogues";
import { catalogueMetric, estimateSavedSpend, evaluateCatalogueConditions, lastDays, compareOp, type GDay } from "./catalogue-eval";

export const DEFAULT_EXCLUSION_CAP_PCT = 20;
export const MAX_EXCLUSION_CAP_PCT = 100;

export interface ProductRuleSettings {
  /** Products whose revenue over the window reaches this are never excluded ("do not exclude if revenue >= Y"). */
  protectRevenue?: { value: number; windowDays: number };
  /** Re-include products this rule excluded once its conditions no longer hold. */
  autoReinclude: boolean;
  /** Skip products with less ad spend than this over the longest window (ignore tiny tests). */
  minSpend: number;
  /** How often the rule is evaluated, in hours. */
  runEveryHours: number;
}

export const DEFAULT_PRODUCT_SETTINGS: ProductRuleSettings = { autoReinclude: false, minSpend: 0, runEveryHours: 24 };

export function parseProductSettings(raw: unknown): ProductRuleSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pr = o.protectRevenue && typeof o.protectRevenue === "object" ? (o.protectRevenue as Record<string, unknown>) : null;
  const protectRevenue =
    pr && typeof pr.value === "number" && pr.value > 0 && typeof pr.windowDays === "number" && pr.windowDays >= 1 && pr.windowDays <= 30
      ? { value: pr.value, windowDays: Math.floor(pr.windowDays) }
      : undefined;
  return {
    protectRevenue,
    autoReinclude: o.autoReinclude === true,
    minSpend: typeof o.minSpend === "number" && o.minSpend >= 0 ? o.minSpend : 0,
    runEveryHours: typeof o.runEveryHours === "number" && o.runEveryHours >= 1 && o.runEveryHours <= 720 ? Math.floor(o.runEveryHours) : 24,
  };
}

export function parseExemptionIds(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

export interface ProductInput {
  id: string;
  title: string;
  stock: number;
  days: GDay[];
}

export interface PlannedProduct {
  productId: string;
  title: string;
  /** Human-readable trigger values, for the run log and approval card. */
  triggers: { text: string; actual: number | null }[];
  /** Estimate: recent daily ad spend x 7. */
  estSavedSpend: number;
}

export type BlockReason = "exempt" | "protected_revenue" | "cooldown" | "already_excluded" | "low_spend" | "cap";

export interface PlanResult {
  toExclude: PlannedProduct[];
  blocked: { productId: string; title: string; reason: BlockReason }[];
  capAllowance: number;
  capHit: boolean;
  catalogSize: number;
  estSavedSpend: number;
}

/** How many more products may be excluded without the excluded share of the catalogue passing capPct. */
export function capAllowance(args: { catalogSize: number; currentlyExcluded: number; capPct: number }): number {
  const cap = Math.min(MAX_EXCLUSION_CAP_PCT, Math.max(0, args.capPct));
  const maxTotal = Math.floor((args.catalogSize * cap) / 100);
  return Math.max(0, maxTotal - args.currentlyExcluded);
}

export class ExclusionCapError extends Error {
  constructor(public readonly detail: { catalogSize: number; currentlyExcluded: number; adding: number; capPct: number }) {
    super(`Exclusion limit reached: ${detail.currentlyExcluded + detail.adding} of ${detail.catalogSize} products would be excluded (limit ${detail.capPct}%).`);
    this.name = "ExclusionCapError";
  }
}

/** Hard assertion used inside the DB transaction that writes membership. Throws if the cap would be exceeded. */
export function assertWithinCap(args: { catalogSize: number; currentlyExcluded: number; adding: number; capPct: number }): void {
  if (args.adding <= 0) return;
  if (args.adding > capAllowance(args)) throw new ExclusionCapError(args);
}

export function isProtectedByRevenue(settings: ProductRuleSettings, days: GDay[], today: string): boolean {
  const p = settings.protectRevenue;
  if (!p) return false;
  const rev = catalogueMetric("revenue", lastDays(days, today, p.windowDays), {});
  return rev != null && compareOp(rev, "gte", p.value);
}

export interface PlanArgs {
  products: ProductInput[];
  conditions: Condition[];
  settings: ProductRuleSettings;
  today: string;
  /** Product ids that must never be excluded (org StoplossExemption + rule-specific exemptions). */
  exempt: Set<string>;
  /** Products already in the system exclusion set. */
  alreadyExcluded: Set<string>;
  /** Products this rule acted on within its cooldown. */
  inCooldown: Set<string>;
  catalogSize: number;
  /** Exclusions already waiting for approval (reserve cap room for them). */
  reserved?: number;
  capPct: number;
}

/** Decide which products to exclude. Worst wasted spend goes first when the cap trims the list. */
export function planExclusions(a: PlanArgs): PlanResult {
  const blocked: PlanResult["blocked"] = [];
  const matched: (PlannedProduct & { spend: number })[] = [];
  const longest = Math.max(0, ...a.conditions.map((c) => c.windowDays ?? 0));
  for (const p of a.products) {
    if (a.exempt.has(p.id)) {
      // Exempt products are never excluded, whatever the numbers say. Only report if they would have matched.
      const r = evaluateCatalogueConditions("PRODUCT", a.conditions, p.days, { stock: p.stock }, a.today);
      if (r.pass) blocked.push({ productId: p.id, title: p.title, reason: "exempt" });
      continue;
    }
    if (a.alreadyExcluded.has(p.id)) continue;
    const r = evaluateCatalogueConditions("PRODUCT", a.conditions, p.days, { stock: p.stock }, a.today);
    if (!r.pass) continue;
    if (a.inCooldown.has(p.id)) { blocked.push({ productId: p.id, title: p.title, reason: "cooldown" }); continue; }
    if (isProtectedByRevenue(a.settings, p.days, a.today)) { blocked.push({ productId: p.id, title: p.title, reason: "protected_revenue" }); continue; }
    if (a.settings.minSpend > 0 && longest > 0) {
      const spent = lastDays(p.days, a.today, longest).reduce((s, d) => s + d.spend, 0);
      if (spent < a.settings.minSpend) { blocked.push({ productId: p.id, title: p.title, reason: "low_spend" }); continue; }
    }
    const spend = lastDays(p.days, a.today, Math.max(1, longest || 7)).reduce((s, d) => s + d.spend, 0);
    matched.push({
      productId: p.id, title: p.title, spend,
      triggers: r.results.map((x) => ({ text: describeCondition("PRODUCT", x.condition), actual: x.value })),
      estSavedSpend: estimateSavedSpend(p.days, a.today),
    });
  }
  matched.sort((x, y) => y.spend - x.spend || x.productId.localeCompare(y.productId));
  const allowance = Math.max(0, capAllowance({ catalogSize: a.catalogSize, currentlyExcluded: a.alreadyExcluded.size, capPct: a.capPct }) - (a.reserved ?? 0));
  const keep = matched.slice(0, allowance);
  for (const m of matched.slice(allowance)) blocked.push({ productId: m.productId, title: m.title, reason: "cap" });
  const toExclude = keep.map(({ spend: _s, ...rest }) => rest);
  return {
    toExclude, blocked, capAllowance: allowance, capHit: matched.length > allowance, catalogSize: a.catalogSize,
    estSavedSpend: Math.round(toExclude.reduce((s, x) => s + x.estSavedSpend, 0) * 100) / 100,
  };
}

/** Products (already excluded by this rule) whose conditions no longer hold: candidates for automatic re-inclusion. */
export function planReinclusions(args: {
  candidates: ProductInput[];
  conditions: Condition[];
  today: string;
  inCooldown: Set<string>;
}): PlannedProduct[] {
  const out: PlannedProduct[] = [];
  for (const p of args.candidates) {
    if (args.inCooldown.has(p.id)) continue;
    const r = evaluateCatalogueConditions("PRODUCT", args.conditions, p.days, { stock: p.stock }, args.today);
    if (r.pass) continue;
    out.push({ productId: p.id, title: p.title, estSavedSpend: 0, triggers: r.results.map((x) => ({ text: describeCondition("PRODUCT", x.condition), actual: x.value })) });
  }
  return out;
}

export const BLOCK_TEXT: Record<BlockReason, string> = {
  exempt: "On your never-exclude list",
  protected_revenue: "Protected: it earns enough revenue",
  cooldown: "Recently handled; waiting out the pause between actions",
  already_excluded: "Already excluded",
  low_spend: "Spent too little to judge",
  cap: "Left out because the exclusion limit was reached",
};
