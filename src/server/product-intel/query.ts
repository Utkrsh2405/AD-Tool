import { db } from "@/server/db";
import {
  applyFiltersAndSort, buildRows, groupingMayDoubleCount, loadFacts, loadProductDims,
  groupKeysOf, productMetricsForWindow, type FactRow, type InsightRow, type PlatformTotals, type RowFilter,
} from "@/server/analytics/product-insights";
import { classifyQuadrants } from "@/lib/product/quadrants";
import { viewSpendOnly, type AnalyticsParams } from "./params";

export interface AnalyticsResult {
  rows: InsightRow[];
  totals: { meta: PlatformTotals; google: PlatformTotals; total: PlatformTotals };
  rowCount: number;
  page: number;
  pageSize: number;
  mayDoubleCount: boolean;
  hasEstimated: boolean;
}

export const sumT = (facts: FactRow[]): PlatformTotals => {
  const t: PlatformTotals = { spend: 0, revenue: 0, orders: 0, impressions: 0, clicks: 0, roas: null, ctr: null, isEstimated: false };
  for (const f of facts) {
    t.spend += f.spend; t.revenue += f.revenue; t.orders += f.orders; t.impressions += f.impressions; t.clicks += f.clicks;
    if (f.isEstimated) t.isEstimated = true;
  }
  t.spend = Math.round(t.spend * 100) / 100;
  t.revenue = Math.round(t.revenue * 100) / 100;
  t.roas = t.spend > 0 ? t.revenue / t.spend : null;
  t.ctr = t.impressions > 0 ? t.clicks / t.impressions : null;
  return t;
};

/**
 * Product analytics rows. Uses the shared fact/dimension loaders from product-insights.ts and adds the
 * product-level filters (status, in stock) that queryProductInsights does not offer. `all` skips paging (CSV export).
 */
export async function loadAnalytics(orgId: string, range: { from: string; to: string }, p: AnalyticsParams, all = false): Promise<AnalyticsResult> {
  let facts = await loadFacts(orgId, range, p.platform);
  if (p.quadrant) {
    // Same classification as the Overview quadrant widget (active products, both platforms, median spend split).
    const keep = new Set(classifyQuadrants(await productMetricsForWindow(orgId, range)).buckets[p.quadrant].ids);
    facts = facts.filter((f) => keep.has(f.productId));
  }
  if (p.status || p.stock) {
    const prods = await db.product.findMany({
      where: {
        store: { orgId }, id: { in: [...new Set(facts.map((f) => f.productId))] },
        ...(p.status ? { status: p.status } : {}),
        ...(p.stock === "in" ? { totalInventory: { gt: 0 } } : p.stock === "out" ? { totalInventory: { lte: 0 } } : {}),
      },
      select: { id: true },
    });
    const keep = new Set(prods.map((x) => x.id));
    facts = facts.filter((f) => keep.has(f.productId));
  }
  const dims = await loadProductDims(orgId, [...new Set(facts.map((f) => f.productId))]);
  const filters: RowFilter[] = [];
  if (p.minSpend !== undefined) filters.push({ metric: "spend", op: "gte", value: p.minSpend });
  if (p.maxSpend !== undefined) filters.push({ metric: "spend", op: "lte", value: p.maxSpend });
  if (p.minRoas !== undefined) filters.push({ metric: "roas", op: "gte", value: p.minRoas });
  if (p.maxRoas !== undefined) filters.push({ metric: "roas", op: "lte", value: p.maxRoas });
  if (viewSpendOnly(p.view)) filters.push({ metric: "spend", op: "gt", value: 0 });
  const list = applyFiltersAndSort(buildRows(facts, dims, p.by), { search: p.search, filters, sort: { key: p.sort, dir: p.dir } });
  // Totals follow the filtered rows: only products that contribute to a visible row are summed (once each).
  const listKeys = new Set(list.map((r) => r.key));
  const inList = new Set<string>();
  for (const [id, d] of dims) if (groupKeysOf(d, p.by).some((g) => listKeys.has(g.key))) inList.add(id);
  const known = facts.filter((f) => inList.has(f.productId));
  const totals = {
    meta: sumT(known.filter((f) => f.platform === "META")),
    google: sumT(known.filter((f) => f.platform === "GOOGLE")),
    total: sumT(known),
  };
  const pageSize = p.pageSize;
  const page = Math.min(p.page, Math.max(1, Math.ceil(list.length / pageSize)));
  return {
    rows: all ? list : list.slice((page - 1) * pageSize, page * pageSize),
    totals, rowCount: list.length, page, pageSize,
    mayDoubleCount: groupingMayDoubleCount(p.by),
    hasEstimated: totals.meta.isEstimated || totals.google.isEstimated,
  };
}

export async function dataReadiness(orgId: string): Promise<{ products: number; hasInsights: boolean; hasConnections: boolean }> {
  const [products, ins, conns] = await Promise.all([
    db.product.count({ where: { store: { orgId } } }),
    db.productInsightDaily.findFirst({ where: { orgId }, select: { id: true } }),
    db.connection.count({ where: { orgId } }),
  ]);
  return { products, hasInsights: !!ins, hasConnections: conns > 0 };
}
