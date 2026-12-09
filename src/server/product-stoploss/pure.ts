/** Pure product-stoploss logic: no db, safe on server and client. All numbers are computed here, never guessed. */
import { formatInr } from "@/lib/format";

export type StoplossMetric = "spend" | "roas" | "revenue" | "websiteRevenue" | "orders" | "stock";
export type StoplossOp = "gt" | "gte" | "lt" | "lte";
export const WINDOWS = [1, 3, 7, 14, 30] as const;

export interface StoplossCond { metric: StoplossMetric; op: StoplossOp; value: number; windowDays: number }
/** Stored in AutomationRule.conditions (an object, so the campaign engine ignores it). */
export interface StoplossConfig { kind: "stoploss"; exclude: StoplossCond[]; keep: StoplossCond[]; action: "EXCLUDE" }

export const METRIC_INFO: Record<StoplossMetric, { label: string; unit: "inr" | "ratio" | "count"; windowed: boolean }> = {
  spend: { label: "Ad spend", unit: "inr", windowed: true },
  roas: { label: "ROAS (revenue per rupee spent)", unit: "ratio", windowed: true },
  revenue: { label: "Revenue from ads", unit: "inr", windowed: true },
  websiteRevenue: { label: "Website revenue (all sources)", unit: "inr", windowed: true },
  orders: { label: "Orders from ads", unit: "count", windowed: true },
  stock: { label: "Stock left", unit: "count", windowed: false },
};
export const OP_LABEL: Record<StoplossOp, string> = { gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most" };

export interface DayRow { date: string; spend: number; revenue: number; orders: number; site: number }
export interface ProductData { id: string; title: string; stock: number; days: DayRow[] }

export const addDays = (day: string, n: number): string => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const istToday = (now: Date): string => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Sum of the N complete days before `today` (today is partial and ignored). */
export function windowTotals(days: DayRow[], today: string, n: number): { spend: number; revenue: number; orders: number; site: number } {
  const from = addDays(today, -n), to = addDays(today, -1);
  const t = { spend: 0, revenue: 0, orders: 0, site: 0 };
  for (const d of days) if (d.date >= from && d.date <= to) { t.spend += d.spend; t.revenue += d.revenue; t.orders += d.orders; t.site += d.site; }
  return t;
}

/** Null when the metric cannot be worked out (e.g. ROAS with no spend). */
export function metricValue(p: ProductData, today: string, metric: StoplossMetric, windowDays: number): number | null {
  if (metric === "stock") return p.stock;
  const t = windowTotals(p.days, today, windowDays);
  switch (metric) {
    case "spend": return t.spend;
    case "revenue": return t.revenue;
    case "websiteRevenue": return t.site;
    case "orders": return t.orders;
    case "roas": return t.spend > 0 ? t.revenue / t.spend : null;
  }
}

export function compare(v: number | null, op: StoplossOp, target: number): boolean {
  if (v === null || !Number.isFinite(v)) return false;
  switch (op) { case "gt": return v > target; case "gte": return v >= target; case "lt": return v < target; case "lte": return v <= target; }
}

export function fmtMetric(metric: StoplossMetric, v: number | null): string {
  if (v === null) return "n/a";
  const u = METRIC_INFO[metric].unit;
  return u === "inr" ? formatInr(Math.round(v)) : u === "ratio" ? `${v.toFixed(2)}x` : String(Math.round(v));
}

export function describeCond(c: StoplossCond): string {
  const m = METRIC_INFO[c.metric];
  const val = m.unit === "inr" ? formatInr(c.value) : m.unit === "ratio" ? `${c.value}x` : String(c.value);
  const span = m.windowed ? ` in the last ${c.windowDays} day${c.windowDays > 1 ? "s" : ""}` : "";
  return `${m.label.replace(/ \(.*\)/, "")} ${OP_LABEL[c.op]} ${val}${span}`;
}

export function describeRule(cfg: StoplossConfig): string {
  const ex = cfg.exclude.map(describeCond).join(" and ") || "no conditions";
  const keep = cfg.keep.length ? ` Never if ${cfg.keep.map(describeCond).join(" or ")}.` : "";
  return `Remove a product when ${ex}.${keep}`;
}

export function parseConfig(raw: unknown): StoplossConfig {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const list = (x: unknown): StoplossCond[] => {
    if (!Array.isArray(x)) return [];
    const out: StoplossCond[] = [];
    for (const r of x) {
      const c = (r ?? {}) as Record<string, unknown>;
      if (typeof c.metric !== "string" || !(c.metric in METRIC_INFO)) continue;
      if (!["gt", "gte", "lt", "lte"].includes(c.op as string)) continue;
      if (typeof c.value !== "number" || !Number.isFinite(c.value) || c.value < 0) continue;
      const w = typeof c.windowDays === "number" && c.windowDays >= 1 && c.windowDays <= 30 ? Math.round(c.windowDays) : 7;
      out.push({ metric: c.metric as StoplossMetric, op: c.op as StoplossOp, value: c.value, windowDays: w });
    }
    return out;
  };
  return { kind: "stoploss", exclude: list(o.exclude), keep: list(o.keep), action: "EXCLUDE" };
}

export function validateConfig(cfg: StoplossConfig): string | null {
  if (cfg.exclude.length === 0) return "Add at least one condition for removing a product.";
  if (cfg.exclude.length > 5 || cfg.keep.length > 5) return "Use at most 5 conditions in each list.";
  return null;
}

export interface Evaluation {
  /** True when the product should be excluded. */
  match: boolean;
  /** Set when a "never remove if" condition protected the product. */
  keptBy: string | null;
  reasons: string[];
  /** Estimated ad spend saved over the next 7 days. An estimate, not a promise. */
  savedEstimate: number;
  spend7d: number;
}

/** Estimate: spend over the last 7 complete days, assumed to continue for the next 7. */
export function estimateSaved(p: ProductData, today: string): number {
  return Math.round(windowTotals(p.days, today, 7).spend);
}

export function evaluateProduct(cfg: StoplossConfig, p: ProductData, today: string): Evaluation {
  const spend7d = windowTotals(p.days, today, 7).spend;
  const none: Evaluation = { match: false, keptBy: null, reasons: [], savedEstimate: 0, spend7d };
  if (cfg.exclude.length === 0) return none;
  // Money guard: a product must have spent in the longest window before we judge it.
  const longest = Math.max(...cfg.exclude.filter((c) => METRIC_INFO[c.metric].windowed).map((c) => c.windowDays), 1);
  if (windowTotals(p.days, today, longest).spend <= 0) return none;
  const reasons: string[] = [];
  for (const c of cfg.exclude) {
    const v = metricValue(p, today, c.metric, c.windowDays);
    if (!compare(v, c.op, c.value)) return none;
    reasons.push(`${describeCond(c)} (actual ${fmtMetric(c.metric, v)})`);
  }
  for (const k of cfg.keep) {
    const v = metricValue(p, today, k.metric, k.windowDays);
    if (compare(v, k.op, k.value)) return { ...none, keptBy: `${describeCond(k)} (actual ${fmtMetric(k.metric, v)})`, reasons };
  }
  return { match: true, keptBy: null, reasons, savedEstimate: estimateSaved(p, today), spend7d };
}

/** Max products that may be excluded at once: cap% of advertised products, at least 1 when cap > 0. */
export function capCount(capPct: number, advertised: number): number {
  if (!(capPct > 0) || advertised <= 0) return 0;
  if (capPct >= 100) return advertised;
  return Math.max(1, Math.floor((advertised * capPct) / 100));
}

export interface Candidate { productId: string; spend7d: number; savedEstimate: number }

/** Biggest spenders first; never more than the room left under the cap. */
export function planWithinCap<T extends Candidate>(cands: T[], alreadyExcluded: number, cap: number): { take: T[]; blocked: T[] } {
  const room = Math.max(0, cap - alreadyExcluded);
  const sorted = [...cands].sort((a, b) => b.spend7d - a.spend7d || a.productId.localeCompare(b.productId));
  return { take: sorted.slice(0, room), blocked: sorted.slice(room) };
}

export interface LogRow { at: Date; rule: string; product: string; status: string; message: string; savedEstimate: number | null; reasons: string }
const STATUS_TEXT: Record<string, string> = { APPLIED: "Removed", PENDING_APPROVAL: "Waiting for approval", SKIPPED: "Skipped", FAILED: "Failed", EVALUATED_NO_MATCH: "Checked, nothing to remove" };
export const statusText = (s: string): string => STATUS_TEXT[s] ?? s;

const q = (v: unknown): string => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const ist = (d: Date): string => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().replace("T", " ").slice(0, 16);

export function runLogCsv(rows: LogRow[]): string {
  const head = ["When (IST)", "Rule", "Product", "What happened", "Details", "Estimated spend saved over 7 days (INR, estimate)", "Why"];
  const lines = rows.map((r) => [ist(r.at), r.rule, r.product, statusText(r.status), r.message, r.savedEstimate ?? "", r.reasons].map(q).join(","));
  return "﻿" + [head.map(q).join(","), ...lines].join("\r\n");
}
