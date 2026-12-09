/**
 * Product-level ad performance (ProductInsightDaily). Conventions: money in INR numbers, ROAS = null when spend is 0,
 * all rates/percentages are FRACTIONS (0.12 = 12%), dates are calendar days (YYYY-MM-DD) stored in @db.Date columns.
 */
import { db } from "@/server/db";

export type Platform = "META" | "GOOGLE";
export type GroupBy = "product" | "category" | "collection" | "vendor" | "productType" | "sku" | "set";
export type SortKey = "name" | "spend" | "revenue" | "roas" | "orders" | "impressions" | "clicks" | "ctr" | "metaSpend" | "googleSpend";

export interface ProductInsightInput {
  orgId: string;
  platform: Platform;
  productId: string;
  sku?: string | null;
  externalProductId?: string | null;
  day: string; // YYYY-MM-DD
  spend: number;
  impressions?: number;
  clicks?: number;
  purchases?: number;
  purchaseValue?: number;
  isEstimated?: boolean;
}

const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * Replaces the rows for the same (org, platform, product, day) keys. The unique key contains a nullable productId,
 * which Postgres does not enforce, so we delete-then-insert in one transaction instead of upserting.
 * Rows without a productId are not accepted (unmatched items are counted by the callers, never stored).
 */
export async function upsertProductInsights(
  rows: ProductInsightInput[],
  /** When set, every row of (org, platform) inside the window is deleted first, so stale rows (e.g. old allocations) go away. */
  replaceWindow?: { orgId: string; platform: Platform; since: string; until: string },
): Promise<{ written: number }> {
  if (replaceWindow) {
    const w = replaceWindow;
    await db.productInsightDaily.deleteMany({ where: { orgId: w.orgId, platform: w.platform, date: { gte: asDate(w.since), lte: asDate(w.until) } } });
  }
  if (!rows.length) return { written: 0 };
  const groups = new Map<string, ProductInsightInput[]>();
  for (const r of rows) {
    const k = `${r.orgId}|${r.platform}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  let written = 0;
  for (const g of groups.values()) {
    const { orgId, platform } = g[0];
    for (let i = 0; i < g.length; i += 2000) {
      const chunk = g.slice(i, i + 2000);
      const cd = [...new Set(chunk.map((r) => r.day))].map(asDate);
      const cp = [...new Set(chunk.map((r) => r.productId))];
      await db.$transaction(
        [
          db.productInsightDaily.deleteMany({ where: { orgId, platform, date: { in: cd }, productId: { in: cp } } }),
          db.productInsightDaily.createMany({
            data: chunk.map((r) => ({
              orgId, platform, productId: r.productId, sku: r.sku ?? null, externalProductId: r.externalProductId ?? null,
              date: asDate(r.day), spend: r.spend, impressions: Math.round(r.impressions ?? 0), clicks: Math.round(r.clicks ?? 0),
              purchases: Math.round(r.purchases ?? 0), purchaseValue: r.purchaseValue ?? 0, isEstimated: !!r.isEstimated,
            })),
          }),
        ],

      );
      written += chunk.length;
    }
  }
  return { written };
}

// ---------- pure aggregation (unit-tested) ----------
export interface PlatformTotals {
  spend: number;
  revenue: number;
  orders: number;
  impressions: number;
  clicks: number;
  roas: number | null;
  ctr: number | null; // fraction
  isEstimated: boolean;
}
export interface InsightRow {
  key: string;
  name: string;
  productCount: number;
  meta: PlatformTotals;
  google: PlatformTotals;
  total: PlatformTotals;
  /** True when any contributing row is allocated rather than measured. */
  isEstimated: boolean;
}
export interface FactRow { productId: string; platform: Platform; spend: number; revenue: number; orders: number; impressions: number; clicks: number; isEstimated: boolean }
export interface ProductDim { id: string; title: string; productType: string | null; vendor: string | null; skus: string[]; collections: { id: string; title: string }[]; sets: { id: string; title: string }[] }

const emptyT = (): PlatformTotals => ({ spend: 0, revenue: 0, orders: 0, impressions: 0, clicks: 0, roas: null, ctr: null, isEstimated: false });
function finish(t: PlatformTotals): PlatformTotals {
  t.spend = Math.round(t.spend * 100) / 100;
  t.revenue = Math.round(t.revenue * 100) / 100;
  t.roas = t.spend > 0 ? t.revenue / t.spend : null;
  t.ctr = t.impressions > 0 ? t.clicks / t.impressions : null;
  return t;
}
function addTo(t: PlatformTotals, f: FactRow) {
  t.spend += f.spend; t.revenue += f.revenue; t.orders += f.orders; t.impressions += f.impressions; t.clicks += f.clicks;
  if (f.isEstimated) t.isEstimated = true;
}

/** Group keys for one product. A product can fall in several groups for "collection" and "set" (double counting). */
export function groupKeysOf(p: ProductDim, groupBy: GroupBy): { key: string; name: string }[] {
  switch (groupBy) {
    case "product": return [{ key: p.id, name: p.title }];
    case "sku": return [{ key: p.skus[0] ?? p.id, name: p.skus[0] ?? p.title }]; // first variant SKU stands for the product
    case "category":
    case "productType": return [{ key: p.productType ?? "(none)", name: p.productType ?? "Uncategorised" }];
    case "vendor": return [{ key: p.vendor ?? "(none)", name: p.vendor ?? "No vendor" }];
    case "collection": return p.collections.length ? p.collections.map((c) => ({ key: c.id, name: c.title })) : [{ key: "(none)", name: "No collection" }];
    case "set": return p.sets.length ? p.sets.map((c) => ({ key: c.id, name: c.title })) : [{ key: "(none)", name: "In no product set" }];
  }
}
/** Collections and sets are many-to-many, so grouped totals can add up to more than the real total. */
export const groupingMayDoubleCount = (g: GroupBy): boolean => g === "collection" || g === "set";

export function buildRows(facts: FactRow[], dims: Map<string, ProductDim>, groupBy: GroupBy): InsightRow[] {
  const rows = new Map<string, InsightRow & { _ids: Set<string> }>();
  for (const f of facts) {
    const p = dims.get(f.productId);
    if (!p) continue;
    for (const g of groupKeysOf(p, groupBy)) {
      let r = rows.get(g.key);
      if (!r) rows.set(g.key, (r = { key: g.key, name: g.name, productCount: 0, meta: emptyT(), google: emptyT(), total: emptyT(), isEstimated: false, _ids: new Set() }));
      addTo(f.platform === "META" ? r.meta : r.google, f);
      addTo(r.total, f);
      r._ids.add(f.productId);
    }
  }
  return [...rows.values()].map(({ _ids, ...r }) => {
    finish(r.meta); finish(r.google); finish(r.total);
    return { ...r, productCount: _ids.size, isEstimated: r.meta.isEstimated || r.google.isEstimated };
  });
}

export interface RowFilter { metric: "spend" | "revenue" | "roas" | "orders" | "impressions" | "clicks"; op: "gt" | "gte" | "lt" | "lte" | "eq"; value: number }
const sortVal = (r: InsightRow, k: SortKey): number | string => {
  switch (k) {
    case "name": return r.name.toLowerCase();
    case "metaSpend": return r.meta.spend;
    case "googleSpend": return r.google.spend;
    default: return r.total[k] ?? -Infinity; // null roas/ctr sorts last when descending
  }
};
export function applyFiltersAndSort(rows: InsightRow[], opts: { search?: string; filters?: RowFilter[]; sort?: { key: SortKey; dir: "asc" | "desc" } }): InsightRow[] {
  const q = opts.search?.trim().toLowerCase();
  let out = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  for (const f of opts.filters ?? []) {
    out = out.filter((r) => {
      const v = r.total[f.metric];
      if (v === null) return false;
      return f.op === "gt" ? v > f.value : f.op === "gte" ? v >= f.value : f.op === "lt" ? v < f.value : f.op === "lte" ? v <= f.value : v === f.value;
    });
  }
  const s = opts.sort ?? { key: "spend" as SortKey, dir: "desc" as const };
  const sign = s.dir === "asc" ? 1 : -1;
  return [...out].sort((a, b) => {
    const x = sortVal(a, s.key), y = sortVal(b, s.key);
    if (x < y) return -1 * sign;
    if (x > y) return 1 * sign;
    return a.key < b.key ? -1 : 1;
  });
}

// ---------- DB query ----------
export interface QueryProductInsightsArgs {
  orgId: string;
  range: { from: string; to: string }; // inclusive calendar days
  platform?: Platform;
  groupBy?: GroupBy;
  search?: string;
  filters?: RowFilter[];
  sort?: { key: SortKey; dir: "asc" | "desc" };
  page?: { page: number; pageSize: number };
}
export interface QueryProductInsightsResult {
  rows: InsightRow[];
  totals: { meta: PlatformTotals; google: PlatformTotals; total: PlatformTotals };
  rowCount: number;
  page: number;
  pageSize: number;
  /** Set for collection/set grouping: sum of rows may exceed the real total. */
  mayDoubleCount: boolean;
  /** Any Meta/Google figure in the window is allocated, not measured at product level. */
  hasEstimated: boolean;
}

export async function loadProductDims(orgId: string, ids?: string[]): Promise<Map<string, ProductDim>> {
  const products = await db.product.findMany({
    where: { store: { orgId }, ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true, title: true, productType: true, vendor: true,
      variants: { select: { sku: true }, orderBy: { id: "asc" } },
      collections: { select: { collection: { select: { id: true, title: true } } } },
      setMembers: { select: { productSet: { select: { id: true, name: true } } } },
    },
  });
  return new Map(
    products.map((p) => [
      p.id,
      {
        id: p.id, title: p.title, productType: p.productType, vendor: p.vendor,
        skus: p.variants.map((v) => v.sku).filter((s): s is string => !!s),
        collections: p.collections.map((c) => c.collection),
        sets: p.setMembers.map((m) => ({ id: m.productSet.id, title: m.productSet.name })),
      } satisfies ProductDim,
    ]),
  );
}

export async function loadFacts(orgId: string, range: { from: string; to: string }, platform?: Platform): Promise<FactRow[]> {
  const g = await db.productInsightDaily.groupBy({
    by: ["productId", "platform", "isEstimated"],
    where: { orgId, productId: { not: null }, date: { gte: asDate(range.from), lte: asDate(range.to) }, ...(platform ? { platform } : {}) },
    _sum: { spend: true, purchaseValue: true, purchases: true, impressions: true, clicks: true },
  });
  return g.map((r) => ({
    productId: r.productId as string, platform: r.platform as Platform, isEstimated: r.isEstimated,
    spend: Number(r._sum.spend ?? 0), revenue: Number(r._sum.purchaseValue ?? 0), orders: r._sum.purchases ?? 0,
    impressions: r._sum.impressions ?? 0, clicks: r._sum.clicks ?? 0,
  }));
}

export async function queryProductInsights(a: QueryProductInsightsArgs): Promise<QueryProductInsightsResult> {
  const groupBy = a.groupBy ?? "product";
  const facts = await loadFacts(a.orgId, a.range, a.platform);
  const dims = await loadProductDims(a.orgId, [...new Set(facts.map((f) => f.productId))]);
  const all = applyFiltersAndSort(buildRows(facts, dims, groupBy), { search: a.search, filters: a.filters, sort: a.sort });
  // Totals are computed from facts (not from rows) so grouped views never double count them.
  const tot = { meta: emptyT(), google: emptyT(), total: emptyT() };
  for (const f of facts) {
    if (!dims.has(f.productId)) continue;
    addTo(f.platform === "META" ? tot.meta : tot.google, f);
    addTo(tot.total, f);
  }
  finish(tot.meta); finish(tot.google); finish(tot.total);
  const pageSize = Math.min(500, Math.max(1, a.page?.pageSize ?? 50));
  const page = Math.max(1, a.page?.page ?? 1);
  return {
    rows: all.slice((page - 1) * pageSize, page * pageSize),
    totals: tot, rowCount: all.length, page, pageSize,
    mayDoubleCount: groupingMayDoubleCount(groupBy),
    hasEstimated: tot.meta.isEstimated || tot.google.isEstimated,
  };
}

/** Per-product metrics for the quadrant/hero/zero-revenue helpers in src/lib/product/quadrants.ts, with live stock. */
export async function productMetricsForWindow(orgId: string, range: { from: string; to: string }, platform?: Platform) {
  const facts = await loadFacts(orgId, range, platform);
  const dims = await db.product.findMany({
    where: { store: { orgId }, status: "ACTIVE" },
    select: { id: true, title: true, totalInventory: true },
  });
  const m = new Map<string, { id: string; title: string; spend: number; revenue: number; orders: number; impressions: number; clicks: number; stock: number }>();
  for (const d of dims) m.set(d.id, { id: d.id, title: d.title, spend: 0, revenue: 0, orders: 0, impressions: 0, clicks: 0, stock: d.totalInventory });
  for (const f of facts) {
    const x = m.get(f.productId);
    if (!x) continue;
    x.spend += f.spend; x.revenue += f.revenue; x.orders += f.orders; x.impressions += f.impressions; x.clicks += f.clicks;
  }
  return [...m.values()];
}

