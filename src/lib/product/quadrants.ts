/**
 * Pure product-performance classifiers. No I/O. Percentages are FRACTIONS; ROAS is null when spend is 0.
 *
 * Quadrant defaults (documented):
 *   - Only products with spend > 0 in the window are classified; others are "unclassified".
 *   - Spend split = MEDIAN spend of the classified products (or a fixed INR value via thresholds.spendSplit).
 *   - ROAS target = 2.0 (thresholds.roasTarget).
 *   High spend + ROAS >= target  -> Best Performers
 *   Low spend  + ROAS >= target  -> High Growth Potential (scale these)
 *   Low spend  + ROAS <  target  -> Low Visibility
 *   High spend + ROAS <  target  -> Poor Performers (money burning)
 *   "High spend" means spend >= split.
 */
export type Quadrant = "HIGH_GROWTH_POTENTIAL" | "BEST_PERFORMERS" | "LOW_VISIBILITY" | "POOR_PERFORMERS";

export const QUADRANT_LABEL: Record<Quadrant, string> = {
  HIGH_GROWTH_POTENTIAL: "High Growth Potential",
  BEST_PERFORMERS: "Best Performers",
  LOW_VISIBILITY: "Low Visibility",
  POOR_PERFORMERS: "Poor Performers",
};

export interface ProductMetric {
  id: string;
  title?: string;
  spend: number;
  revenue: number;
  orders: number;
  impressions?: number;
  clicks?: number;
  /** Units in stock (sum of variants). Undefined = unknown. */
  stock?: number;
}

export interface Thresholds {
  /** "median" or a fixed INR amount. */
  spendSplit: "median" | number;
  roasTarget: number;
}
export const DEFAULT_THRESHOLDS: Thresholds = { spendSplit: "median", roasTarget: 2 };

export const roasOf = (spend: number, revenue: number): number | null => (spend > 0 ? revenue / spend : null);

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface QuadrantResult {
  spendSplit: number;
  roasTarget: number;
  byProduct: Record<string, Quadrant>;
  unclassified: string[];
  buckets: Record<Quadrant, { count: number; spend: number; revenue: number; roas: number | null; ids: string[] }>;
}

export function classifyQuadrants(products: ProductMetric[], t: Partial<Thresholds> = {}): QuadrantResult {
  const th = { ...DEFAULT_THRESHOLDS, ...t };
  const active = products.filter((p) => p.spend > 0);
  const split = th.spendSplit === "median" ? median(active.map((p) => p.spend)) : th.spendSplit;
  const buckets = {} as QuadrantResult["buckets"];
  for (const q of Object.keys(QUADRANT_LABEL) as Quadrant[]) buckets[q] = { count: 0, spend: 0, revenue: 0, roas: null, ids: [] };
  const byProduct: Record<string, Quadrant> = {};
  for (const p of active) {
    const highSpend = p.spend >= split;
    const goodRoas = p.revenue / p.spend >= th.roasTarget;
    const q: Quadrant = highSpend ? (goodRoas ? "BEST_PERFORMERS" : "POOR_PERFORMERS") : goodRoas ? "HIGH_GROWTH_POTENTIAL" : "LOW_VISIBILITY";
    byProduct[p.id] = q;
    const b = buckets[q];
    b.count += 1;
    b.spend += p.spend;
    b.revenue += p.revenue;
    b.ids.push(p.id);
  }
  for (const q of Object.keys(buckets) as Quadrant[]) buckets[q].roas = roasOf(buckets[q].spend, buckets[q].revenue);
  return { spendSplit: split, roasTarget: th.roasTarget, byProduct, unclassified: products.filter((p) => !(p.spend > 0)).map((p) => p.id), buckets };
}

/**
 * Wasted spend = spend on products with ZERO purchases across the whole window.
 * (Window-level, not day-level: a product that sold once in the window is not "wasted".)
 */
export function wastedSpend(products: ProductMetric[]): { total: number; products: ProductMetric[] } {
  const w = products.filter((p) => p.spend > 0 && p.orders === 0 && !(p.revenue > 0));
  return { total: w.reduce((s, p) => s + p.spend, 0), products: w.sort((a, b) => b.spend - a.spend) };
}

/** Hero products: top N by revenue among products meeting the ROAS target (spend must be > 0). */
export function heroProducts(products: ProductMetric[], opts: { roasTarget?: number; limit?: number } = {}): ProductMetric[] {
  const target = opts.roasTarget ?? DEFAULT_THRESHOLDS.roasTarget;
  return products
    .filter((p) => p.spend > 0 && p.revenue / p.spend >= target)
    .sort((a, b) => b.revenue - a.revenue || (a.id < b.id ? -1 : 1))
    .slice(0, opts.limit ?? 10);
}

/** Products that were advertised (spend > 0) but earned nothing, biggest spend first. */
export function zeroRevenueProducts(products: ProductMetric[]): ProductMetric[] {
  return products.filter((p) => p.spend > 0 && p.revenue <= 0).sort((a, b) => b.spend - a.spend || (a.id < b.id ? -1 : 1));
}

/** Products that earned revenue in the window but have nothing in stock now (unknown stock is skipped). */
export function outOfStockWithRevenue(products: ProductMetric[]): ProductMetric[] {
  return products.filter((p) => p.revenue > 0 && p.stock !== undefined && p.stock <= 0).sort((a, b) => b.revenue - a.revenue || (a.id < b.id ? -1 : 1));
}

export interface StockDonut {
  inStock: number;
  low: number;
  outOfStock: number;
  unknown: number;
  total: number;
}
/** Stock donut inputs: out = stock <= 0, low = 1..lowThreshold (default 5), else in stock. */
export function stockDonut(products: ProductMetric[], lowThreshold = 5): StockDonut {
  const d: StockDonut = { inStock: 0, low: 0, outOfStock: 0, unknown: 0, total: products.length };
  for (const p of products) {
    if (p.stock === undefined) d.unknown += 1;
    else if (p.stock <= 0) d.outOfStock += 1;
    else if (p.stock <= lowThreshold) d.low += 1;
    else d.inStock += 1;
  }
  return d;
}
