import { db } from "@/server/db";
import { addDays, dayToDate, dateToDay, eachDay } from "@/server/analytics/filters";
import {
  classifyQuadrants, heroProducts, outOfStockWithRevenue, roasOf, stockDonut, wastedSpend, zeroRevenueProducts,
  QUADRANT_LABEL, type ProductMetric, type Quadrant, type StockDonut,
} from "@/lib/product/quadrants";

/**
 * Data for the Overview product widgets (spec section 2).
 *
 * Definitions (also shown to users in the UI):
 *  - Catalog ad spend: spend on ads tied to individual products = sum of ProductInsightDaily.spend (Meta catalog/dynamic ads,
 *    Google Shopping/PMax product rows). Meta figures flagged isEstimated are allocated, not measured per product.
 *  - Potential ad spend saved ("Product Stop Loss"): wastedSpend() = spend on products with ZERO purchases in the whole window.
 *    It is an estimate of what a stop-loss rule could have saved, not a guarantee.
 *  - Out of stock %: share of ACTIVE products with 0 units in stock now (live stock, not stock during the window).
 */

export interface WidgetProduct extends ProductMetric { title: string; sku: string | null }

export interface QuadrantCard { key: Quadrant; label: string; count: number; spend: number; roas: number | null; sharePct: number }
export interface TrendPoint { weekStart: string; label: string; counts: Record<Quadrant, number> }

export interface ProductTable { totalSpend: number; roas: number | null; count: number; rows: { id: string; title: string; sku: string | null; spend: number; revenue: number; roas: number | null }[] }

export interface WidgetData {
  range: { from: string; to: string };
  hasProductData: boolean;
  hasEstimated: boolean;
  catalog: { meta: number; google: number; total: number; spark: number[]; previous: number | null };
  stopLoss: { total: number; productCount: number; top: { id: string; title: string; sku: string | null; spend: number }[] };
  stock: StockDonut & { outPct: number; topOut: { id: string; title: string; sku: string | null; revenue: number }[] };
  quadrants: { cards: QuadrantCard[]; classified: number; spendSplit: number; roasTarget: number; trend: TrendPoint[] };
  hero: ProductTable;
  highGrowth: ProductTable;
  zero: ProductTable;
}

// ---------- pure helpers (unit tested) ----------

/** Monday (UTC calendar) of the week containing `day`. */
export function weekStart(day: string): string {
  const dow = (dayToDate(day).getUTCDay() + 6) % 7; // Mon=0
  return addDays(day, -dow);
}

export const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

export function quadrantCards(products: ProductMetric[]): { cards: QuadrantCard[]; classified: number; spendSplit: number; roasTarget: number } {
  const r = classifyQuadrants(products);
  const classified = Object.values(r.buckets).reduce((s, b) => s + b.count, 0);
  const order: Quadrant[] = ["BEST_PERFORMERS", "HIGH_GROWTH_POTENTIAL", "LOW_VISIBILITY", "POOR_PERFORMERS"];
  return {
    cards: order.map((key) => ({ key, label: QUADRANT_LABEL[key], count: r.buckets[key].count, spend: r.buckets[key].spend, roas: r.buckets[key].roas, sharePct: pct(r.buckets[key].count, classified) })),
    classified, spendSplit: r.spendSplit, roasTarget: r.roasTarget,
  };
}

export interface DailyFact { productId: string; date: string; spend: number; revenue: number; orders: number }

/** Per-week quadrant counts, classifying each week's per-product totals on their own. Weeks are Monday-based; oldest first. */
export function quadrantTrend(facts: DailyFact[], maxWeeks = 12): TrendPoint[] {
  const byWeek = new Map<string, Map<string, ProductMetric>>();
  for (const f of facts) {
    const w = weekStart(f.date);
    let m = byWeek.get(w);
    if (!m) byWeek.set(w, (m = new Map()));
    const x = m.get(f.productId) ?? { id: f.productId, spend: 0, revenue: 0, orders: 0 };
    x.spend += f.spend; x.revenue += f.revenue; x.orders += f.orders;
    m.set(f.productId, x);
  }
  return [...byWeek.keys()].sort().slice(-maxWeeks).map((w) => {
    const r = classifyQuadrants([...byWeek.get(w)!.values()]);
    const counts = {} as Record<Quadrant, number>;
    for (const q of Object.keys(QUADRANT_LABEL) as Quadrant[]) counts[q] = r.buckets[q].count;
    return { weekStart: w, label: dayToDate(w).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), counts };
  });
}

export function toTable(products: WidgetProduct[], limit = 5): ProductTable {
  const spend = products.reduce((s, p) => s + p.spend, 0);
  const revenue = products.reduce((s, p) => s + p.revenue, 0);
  return {
    totalSpend: spend, roas: roasOf(spend, revenue), count: products.length,
    rows: products.slice(0, limit).map((p) => ({ id: p.id, title: p.title, sku: p.sku, spend: p.spend, revenue: p.revenue, roas: roasOf(p.spend, p.revenue) })),
  };
}

export function buildWidgetData(args: {
  range: { from: string; to: string };
  products: WidgetProduct[];
  daily: DailyFact[];
  catalogDaily: { date: string; platform: "META" | "GOOGLE"; spend: number }[];
  previousCatalog: number | null;
  hasEstimated: boolean;
}): WidgetData {
  const { products, range } = args;
  const w = wastedSpend(products) as { total: number; products: WidgetProduct[] };
  const donut = stockDonut(products);
  const known = donut.total - donut.unknown;
  const byDay = new Map<string, number>();
  let meta = 0, google = 0;
  for (const r of args.catalogDaily) {
    byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.spend);
    if (r.platform === "META") meta += r.spend; else google += r.spend;
  }
  const q = quadrantCards(products);
  const byProduct = classifyQuadrants(products).byProduct;
  return {
    range,
    hasProductData: products.some((p) => p.spend > 0),
    hasEstimated: args.hasEstimated,
    catalog: { meta, google, total: meta + google, spark: eachDay(range.from, range.to).map((d) => byDay.get(d) ?? 0), previous: args.previousCatalog },
    stopLoss: { total: w.total, productCount: w.products.length, top: w.products.slice(0, 3).map((p) => ({ id: p.id, title: p.title, sku: p.sku, spend: p.spend })) },
    stock: {
      ...donut, outPct: pct(donut.outOfStock, known),
      topOut: (outOfStockWithRevenue(products) as WidgetProduct[]).slice(0, 5).map((p) => ({ id: p.id, title: p.title, sku: p.sku, revenue: p.revenue })),
    },
    quadrants: { ...q, trend: quadrantTrend(args.daily) },
    // Totals cover every hero product; only the first 5 rows are listed.
    hero: toTable(heroProducts(products, { limit: products.length }) as WidgetProduct[]),
    highGrowth: toTable(products.filter((p) => byProduct[p.id] === "HIGH_GROWTH_POTENTIAL").sort((a, b) => b.revenue - a.revenue)),
    zero: toTable(zeroRevenueProducts(products) as WidgetProduct[]),
  };
}

// ---------- DB loader ----------

const MAX_TREND_DAYS = 84;

export async function loadDashboardWidgets(orgId: string, range: { from: string; to: string }): Promise<WidgetData> {
  const days = eachDay(range.from, range.to).length;
  const prevRange = { from: addDays(range.from, -days), to: addDays(range.from, -1) };
  const trendFrom = days > MAX_TREND_DAYS ? addDays(range.to, -(MAX_TREND_DAYS - 1)) : range.from;

  const [prods, facts, dailyRows, prevAgg] = await Promise.all([
    db.product.findMany({
      where: { store: { orgId }, status: "ACTIVE" },
      select: { id: true, title: true, totalInventory: true, variants: { select: { sku: true }, take: 1, orderBy: { id: "asc" } } },
    }),
    db.productInsightDaily.findMany({
      where: { orgId, productId: { not: null }, date: { gte: dayToDate(range.from), lte: dayToDate(range.to) } },
      select: { productId: true, platform: true, date: true, spend: true, purchaseValue: true, purchases: true, isEstimated: true },
    }),
    db.productInsightDaily.findMany({
      where: { orgId, productId: { not: null }, date: { gte: dayToDate(trendFrom), lte: dayToDate(range.to) } },
      select: { productId: true, date: true, spend: true, purchaseValue: true, purchases: true },
    }),
    db.productInsightDaily.aggregate({ where: { orgId, date: { gte: dayToDate(prevRange.from), lte: dayToDate(prevRange.to) } }, _sum: { spend: true } }),
  ]);

  const m = new Map<string, WidgetProduct>();
  for (const p of prods) m.set(p.id, { id: p.id, title: p.title, sku: p.variants[0]?.sku ?? null, spend: 0, revenue: 0, orders: 0, stock: p.totalInventory });
  let hasEstimated = false;
  for (const f of facts) {
    if (f.isEstimated) hasEstimated = true;
    const x = f.productId ? m.get(f.productId) : undefined;
    if (!x) continue;
    x.spend += Number(f.spend); x.revenue += Number(f.purchaseValue); x.orders += f.purchases;
  }
  return buildWidgetData({
    range,
    products: [...m.values()],
    daily: dailyRows.filter((r) => r.productId && m.has(r.productId)).map((r) => ({ productId: r.productId as string, date: dateToDay(r.date), spend: Number(r.spend), revenue: Number(r.purchaseValue), orders: r.purchases })),
    catalogDaily: facts.map((f) => ({ date: dateToDay(f.date), platform: f.platform as "META" | "GOOGLE", spend: Number(f.spend) })),
    previousCatalog: prevAgg._sum.spend === null ? null : Number(prevAgg._sum.spend),
    hasEstimated,
  });
}

// ---------- catalog sync status ----------

export interface SyncStatusData {
  lastSyncAt: string | null;
  productCount: number;
  /** Product count recorded by the previous sync, when available. */
  before: number | null;
  changePct: number | null;
  frequency: string;
  sources: { label: string; at: string | null }[];
}

export async function loadSyncStatus(orgId: string): Promise<SyncStatusData> {
  const [count, runs, stores] = await Promise.all([
    db.product.count({ where: { store: { orgId } } }),
    db.syncRun.findMany({ where: { orgId, status: "SUCCESS", kind: { not: "CATALOG_PUSH" } }, orderBy: { finishedAt: "desc" }, take: 6, select: { platform: true, finishedAt: true, cursor: true } }),
    db.store.findMany({ where: { orgId }, select: { lastOrderSyncAt: true } }),
  ]);
  // Sync cursors may carry a productCount watermark; if none is recorded we say so instead of guessing.
  const counts = runs.map((r) => (r.cursor && typeof r.cursor === "object" && !Array.isArray(r.cursor) ? (r.cursor as Record<string, unknown>).productCount : undefined)).filter((n): n is number => typeof n === "number");
  const before = counts.length > 1 ? counts[1] : null;
  const storeLast = stores.map((s) => s.lastOrderSyncAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
  const last = runs[0]?.finishedAt ?? (storeLast ? new Date(storeLast) : null);
  const seen = new Set<string>();
  const sources: SyncStatusData["sources"] = [];
  for (const r of runs) {
    if (seen.has(r.platform)) continue;
    seen.add(r.platform);
    const p = String(r.platform);
    sources.push({ label: p === "SHOPIFY" ? "Shopify store" : p === "META" ? "Meta Ads" : p === "GOOGLE" ? "Google Ads" : p, at: r.finishedAt?.toISOString() ?? null });
  }
  return {
    lastSyncAt: last ? last.toISOString() : null,
    productCount: count,
    before,
    changePct: before && before > 0 ? Math.round(((count - before) / before) * 1000) / 10 : null,
    frequency: "Ad numbers refresh through the day. Your product catalog updates when products change in Shopify.",
    sources,
  };
}
