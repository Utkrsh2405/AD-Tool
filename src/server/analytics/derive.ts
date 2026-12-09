import type { MetricValues } from "@/lib/metrics/types";

/** Additive (summable) base quantities. Derived metrics are computed from sums over the WHOLE range. */
export const BASE_KEYS = [
  "gross_sales", "discounts", "refunds", "net_sales", "orders", "units", "new_customers", "tax_gst", "shipping", "cogs",
  "meta_spend", "google_spend", "ad_spend", "performance_spend", "branding_spend", "retention_spend",
  "impressions", "clicks", "link_clicks", "reach",
  "meta_purchases", "google_purchases", "meta_pv", "google_pv", "pv_total",
  "cod_orders", "prepaid_orders", "rto_orders", "rto_net_sales",
] as const;
export type BaseKey = (typeof BASE_KEYS)[number];
export type Base = Record<BaseKey, number>;

export function emptyBase(): Base {
  const b = {} as Base;
  for (const k of BASE_KEYS) b[k] = 0;
  return b;
}
export function addBase(into: Base, add: Partial<Base>): void {
  for (const k of BASE_KEYS) into[k] += add[k] ?? 0;
}
export function sumBases(list: Base[]): Base {
  const t = emptyBase();
  for (const b of list) addBase(t, b);
  return t;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
function div(a: number, b: number): number | null {
  if (!b) return null;
  const v = a / b;
  return Number.isFinite(v) ? v : null;
}
const MONEY: ReadonlySet<string> = new Set([
  "gross_sales", "discounts", "refunds", "net_sales", "tax_gst", "shipping", "cogs", "meta_spend", "google_spend", "ad_spend",
  "performance_spend", "branding_spend", "retention_spend", "rto_net_sales",
]);

/** Public MetricValues for a base-sum record. Divide-by-zero gives null. Internal pv_* keys are not exposed. */
export function deriveAll(b: Base): MetricValues {
  const out: MetricValues = {};
  for (const k of BASE_KEYS) {
    if (k === "meta_pv" || k === "google_pv" || k === "pv_total") continue;
    out[k] = MONEY.has(k) ? round2(b[k]) : b[k];
  }
  const grossProfit = b.net_sales - b.cogs;
  const netOfRto = b.net_sales - b.rto_net_sales;
  out.returning_customers = b.orders - b.new_customers;
  out.new_customer_pct = div(b.new_customers, b.orders);
  out.aov = div(b.net_sales, b.orders);
  out.gross_profit = round2(grossProfit);
  out.gross_margin = div(grossProfit, b.net_sales);
  out.mer = div(b.net_sales, b.ad_spend);
  out.performance_mer = div(b.net_sales, b.performance_spend);
  out.meta_roas = div(b.meta_pv, b.meta_spend);
  out.google_roas = div(b.google_pv, b.google_spend);
  out.platform_roas = div(b.pv_total, b.ad_spend);
  out.cpa = div(b.ad_spend, b.orders);
  out.cac = div(b.ad_spend, b.new_customers);
  out.ctr = div(b.clicks, b.impressions);
  out.cpc = div(b.ad_spend, b.clicks);
  out.cpm = div(b.ad_spend * 1000, b.impressions);
  out.cod_pct = div(b.cod_orders, b.orders);
  out.prepaid_pct = div(b.prepaid_orders, b.orders);
  out.rto_pct = div(b.rto_orders, b.orders);
  out.net_of_rto_sales = round2(netOfRto);
  out.delivered_roas = div(netOfRto, b.ad_spend);
  return out;
}
