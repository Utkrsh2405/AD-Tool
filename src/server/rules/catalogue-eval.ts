/**
 * Pure evaluation of catalogue-style conditions (PRODUCT / CREATIVE / AD rules). No db / network imports.
 * Conditions use the shape from src/lib/rules/catalogues.ts: { metric, op: gt|gte|lt|lte|eq|neq, value, windowDays? }.
 */
import type { Condition, Operator, RuleEntityType } from "@/lib/rules/catalogues";
import { getMetric } from "@/lib/rules/catalogues";
import { addDays } from "./conditions";

export interface GDay {
  date: string; // YYYY-MM-DD
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
  videoViews3s?: number;
  /** impressions-weighted below; null when unknown */
  frequency?: number | null;
}

export interface PointFacts {
  /** Units in stock (product stock, or stock of the product an ad promotes). null = unknown. */
  stock?: number | null;
  ageDays?: number | null;
}

export const MAX_COND_WINDOW = 30;

export function compareOp(v: number, op: Operator, target: number): boolean {
  switch (op) {
    case "gt": return v > target;
    case "gte": return v >= target;
    case "lt": return v < target;
    case "lte": return v <= target;
    case "eq": return v === target;
    case "neq": return v !== target;
  }
}

/** The N complete days before `today` (today is partial). Missing days count as zero. */
export function lastDays(rows: GDay[], today: string, n: number): GDay[] {
  const by = new Map(rows.map((r) => [r.date, r]));
  const out: GDay[] = [];
  for (let i = n; i >= 1; i--) {
    const date = addDays(today, -i);
    out.push(by.get(date) ?? { date, spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, videoViews3s: 0, frequency: null });
  }
  return out;
}

/** Aggregate a metric. Returns null when it is undefined (for example ROAS with no spend). */
export function catalogueMetric(key: string, days: GDay[], facts: PointFacts): number | null {
  const sum = (f: (d: GDay) => number) => days.reduce((a, d) => a + f(d), 0);
  const spend = sum((d) => d.spend);
  switch (key) {
    case "spend": return spend;
    case "revenue": return sum((d) => d.purchaseValue);
    case "orders": return sum((d) => d.purchases);
    case "roas": return spend > 0 ? sum((d) => d.purchaseValue) / spend : null;
    case "cpa": { const p = sum((d) => d.purchases); return p > 0 ? spend / p : null; }
    case "ctr": { const i = sum((d) => d.impressions); return i > 0 ? (sum((d) => d.clicks) / i) * 100 : null; }
    case "hookRate": { const i = sum((d) => d.impressions); return i > 0 ? (sum((d) => d.videoViews3s ?? 0) / i) * 100 : null; }
    case "frequency": {
      const w = days.filter((d) => d.frequency != null && d.impressions > 0);
      const imp = w.reduce((a, d) => a + d.impressions, 0);
      return imp > 0 ? w.reduce((a, d) => a + (d.frequency ?? 0) * d.impressions, 0) / imp : null;
    }
    case "stock":
    case "linkedStock": return facts.stock ?? null;
    case "ageDays": return facts.ageDays ?? null;
    default: return null;
  }
}

export interface CatalogueResult { condition: Condition; pass: boolean; value: number | null }

export function evaluateCatalogueCondition(entity: RuleEntityType, c: Condition, rows: GDay[], facts: PointFacts, today: string): CatalogueResult {
  const m = getMetric(entity, c.metric);
  if (!m) return { condition: c, pass: false, value: null };
  const n = m.windows.length === 0 ? 0 : Math.min(MAX_COND_WINDOW, Math.max(1, c.windowDays ?? 7));
  const days = n === 0 ? [] : lastDays(rows, today, n);
  const value = catalogueMetric(c.metric, days, facts);
  return { condition: c, pass: value != null && compareOp(value, c.op, c.value), value };
}

/** All conditions must pass (AND). An empty list never matches (safety). */
export function evaluateCatalogueConditions(entity: RuleEntityType, cs: Condition[], rows: GDay[], facts: PointFacts, today: string): { pass: boolean; results: CatalogueResult[] } {
  if (cs.length === 0) return { pass: false, results: [] };
  const results = cs.map((c) => evaluateCatalogueCondition(entity, c, rows, facts, today));
  return { pass: results.every((r) => r.pass), results };
}

const OPS: Operator[] = ["gt", "gte", "lt", "lte", "eq", "neq"];

/** Defensive parse of stored JSON conditions for an entity type. */
export function parseCatalogueConditions(entity: RuleEntityType, raw: unknown): Condition[] {
  if (!Array.isArray(raw)) return [];
  const out: Condition[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.metric !== "string" || !getMetric(entity, o.metric)) continue;
    if (!OPS.includes(o.op as Operator)) continue;
    if (typeof o.value !== "number" || !Number.isFinite(o.value)) continue;
    const m = getMetric(entity, o.metric)!;
    const windowDays = m.windows.length === 0 ? undefined : typeof o.windowDays === "number" && o.windowDays >= 1 && o.windowDays <= MAX_COND_WINDOW ? Math.floor(o.windowDays) : 7;
    out.push({ metric: o.metric, op: o.op as Operator, value: o.value, windowDays });
  }
  return out;
}

/** Longest lookback among conditions (0 when all are point-in-time). */
export function longestWindow(cs: Condition[]): number {
  return Math.max(0, ...cs.map((c) => c.windowDays ?? 0));
}

/** Estimated spend avoided: the recent daily run rate (last 7 complete days) times `horizonDays`. It is an estimate, not a measurement. */
export function estimateSavedSpend(rows: GDay[], today: string, horizonDays = 7): number {
  const days = lastDays(rows, today, 7);
  const perDay = days.reduce((a, d) => a + d.spend, 0) / 7;
  return Math.round(perDay * horizonDays * 100) / 100;
}
