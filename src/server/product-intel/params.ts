/** Pure URL-param parsing and canned-view presets for Product Analytics (no DB, unit-tested). */
import type { GroupBy, SortKey } from "@/server/analytics/product-insights";
import type { CannedView } from "@/server/reports/views";
import { QUADRANT_LABEL, type Quadrant } from "@/lib/product/quadrants";

export const ANALYZE_BY: { id: GroupBy; label: string }[] = [
  { id: "product", label: "Product" },
  { id: "category", label: "Category" },
  { id: "collection", label: "Collection" },
  { id: "vendor", label: "Vendor" },
  { id: "productType", label: "Product type" },
  { id: "sku", label: "SKU / variant" },
  { id: "set", label: "Product set" },
];
const GROUPS = new Set<string>(ANALYZE_BY.map((a) => a.id));
const SORTS = new Set<string>(["name", "spend", "revenue", "roas", "orders", "impressions", "clicks", "ctr", "metaSpend", "googleSpend"]);

export interface AnalyticsParams {
  by: GroupBy;
  view: string;
  search: string;
  platform?: "META" | "GOOGLE";
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
  stock?: "in" | "out";
  /** Overview quadrant (Best Performers etc.): keeps only the products the dashboard puts in that quadrant. */
  quadrant?: Quadrant;
  minSpend?: number;
  maxSpend?: number;
  minRoas?: number;
  maxRoas?: number;
  sort: SortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
  chart: boolean;
}

export type CannedProductView = CannedView & { by: GroupBy; sortKey: SortKey; dir: "asc" | "desc"; spendOnly?: boolean; blurb: string };

export const CANNED_VIEWS: CannedProductView[] = [
  { id: "all", label: "All products", by: "product", sortKey: "spend", dir: "desc", blurb: "Every product with ad activity, biggest spenders first." },
  { id: "top-categories", label: "Top categories", by: "category", sortKey: "revenue", dir: "desc", spendOnly: true, blurb: "Categories that bring in the most ad-driven sales." },
  { id: "lagging-categories", label: "Lagging categories", by: "category", sortKey: "roas", dir: "asc", spendOnly: true, blurb: "Categories that return the least for each rupee spent." },
  { id: "top-products", label: "Top products", by: "product", sortKey: "revenue", dir: "desc", spendOnly: true, blurb: "Products with the highest ad-driven sales." },
  { id: "lagging-products", label: "Lagging products", by: "product", sortKey: "roas", dir: "asc", spendOnly: true, blurb: "Products that return the least for each rupee spent." },
];

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
function num(v: string | string[] | undefined): number | undefined {
  const s = one(v);
  if (s === undefined || s.trim() === "") return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function parseAnalyticsParams(sp: SP): AnalyticsParams {
  const view = CANNED_VIEWS.find((v) => v.id === one(sp.view)) ?? CANNED_VIEWS[0];
  const byRaw = one(sp.by);
  const by = byRaw && GROUPS.has(byRaw) ? (byRaw as GroupBy) : view.by;
  const sortRaw = one(sp.sort);
  const platform = one(sp.platform);
  const status = one(sp.status);
  const stock = one(sp.stock);
  const quadrant = one(sp.quadrant);
  const size = Number(one(sp.size));
  const page = Math.floor(Number(one(sp.page)));
  const dir = one(sp.dir);
  return {
    by, view: view.id, search: (one(sp.q) ?? "").slice(0, 100),
    platform: platform === "META" || platform === "GOOGLE" ? platform : undefined,
    status: status === "ACTIVE" || status === "DRAFT" || status === "ARCHIVED" ? status : undefined,
    stock: stock === "in" || stock === "out" ? stock : undefined,
    quadrant: quadrant && Object.hasOwn(QUADRANT_LABEL, quadrant) ? (quadrant as Quadrant) : undefined,
    minSpend: num(sp.minSpend), maxSpend: num(sp.maxSpend), minRoas: num(sp.minRoas), maxRoas: num(sp.maxRoas),
    sort: sortRaw && SORTS.has(sortRaw) ? (sortRaw as SortKey) : view.sortKey,
    dir: dir === "asc" || dir === "desc" ? dir : view.dir,
    page: Number.isFinite(page) && page > 0 ? page : 1,
    pageSize: [25, 50, 100, 200].includes(size) ? size : 50,
    chart: one(sp.chart) === "1",
  };
}

/** Whether the canned view hides rows with no spend (so "lagging" never lists untouched products). */
export const viewSpendOnly = (id: string) => !!CANNED_VIEWS.find((v) => v.id === id)?.spendOnly;

/** Serialisable summary of the active filters, stored with a saved report. */
export function filtersOf(p: AnalyticsParams): Record<string, string | number> {
  const o: Record<string, string | number> = {};
  if (p.search) o.q = p.search;
  if (p.platform) o.platform = p.platform;
  if (p.status) o.status = p.status;
  if (p.stock) o.stock = p.stock;
  if (p.quadrant) o.quadrant = p.quadrant;
  for (const k of ["minSpend", "maxSpend", "minRoas", "maxRoas"] as const) {
    const v = p[k];
    if (v !== undefined) o[k] = v;
  }
  return o;
}
