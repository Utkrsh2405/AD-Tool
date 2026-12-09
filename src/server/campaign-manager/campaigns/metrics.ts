/** Pure helpers for the campaign list: metric maths, filtering, sorting, paging. No DB access. */

export interface Sums {
  spend: number; impressions: number; clicks: number; purchases: number; purchaseValue: number;
  addToCart: number; /** sum(frequency * impressions), for an impression-weighted average */ freqWeighted: number;
  /** Impressions on days that carry a frequency value: the divisor, so rows without frequency (Google) do not dilute the average. */ freqImpressions: number;
}
export const EMPTY_SUMS: Sums = { spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, addToCart: 0, freqWeighted: 0, freqImpressions: 0 };

export interface Metrics {
  spend: number; impressions: number; ctr: number | null; frequency: number | null;
  /** null when no add-to-cart events are stored for the range. */
  cartAdds: number | null; purchases: number; cpa: number | null; roas: number | null;
}

export function addSums(a: Sums, b: Sums): Sums {
  return {
    spend: a.spend + b.spend, impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks, purchases: a.purchases + b.purchases,
    purchaseValue: a.purchaseValue + b.purchaseValue, addToCart: a.addToCart + b.addToCart, freqWeighted: a.freqWeighted + b.freqWeighted, freqImpressions: a.freqImpressions + b.freqImpressions,
  };
}

export function toMetrics(s: Sums): Metrics {
  return {
    spend: s.spend,
    impressions: s.impressions,
    ctr: s.impressions > 0 ? (s.clicks / s.impressions) * 100 : null,
    frequency: s.freqImpressions > 0 && s.freqWeighted > 0 ? s.freqWeighted / s.freqImpressions : null,
    cartAdds: s.addToCart > 0 ? s.addToCart : null,
    purchases: s.purchases,
    cpa: s.purchases > 0 ? s.spend / s.purchases : null,
    roas: s.spend > 0 ? s.purchaseValue / s.spend : null,
  };
}

export type StatusTab = "all" | "active" | "paused";
export type DurationBucket = "" | "new" | "month" | "quarter" | "old";
export type RoasBand = "" | "below1" | "1to2" | "above2";

export interface ListQuery {
  platform: "" | "META" | "GOOGLE";
  tab: StatusTab;
  q: string; type: string; objective: string; owner: string; duration: DurationBucket;
  minSpend: number | null; roas: RoasBand;
  sort: string; desc: boolean; page: number; pageSize: number;
}

const pick = <T extends string>(v: string | undefined, allowed: readonly T[], d: T): T => ((allowed as readonly string[]).includes(v ?? "") ? (v as T) : d);

export function parseListQuery(sp: Record<string, string | string[] | undefined>): ListQuery {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const n = (k: string) => { const v = Number(s(k)); return s(k) !== "" && Number.isFinite(v) && v >= 0 ? v : null; };
  return {
    platform: pick(s("platform").toUpperCase(), ["", "META", "GOOGLE"] as const, ""),
    tab: pick(s("tab"), ["all", "active", "paused"] as const, "all"),
    q: s("q").slice(0, 100), type: s("type"), objective: s("objective"), owner: s("owner").slice(0, 80),
    duration: pick(s("duration"), ["", "new", "month", "quarter", "old"] as const, ""),
    minSpend: n("minSpend"), roas: pick(s("roas"), ["", "below1", "1to2", "above2"] as const, ""),
    sort: s("sort") || "spend", desc: s("dir") !== "asc",
    page: Math.max(0, Math.floor(n("page") ?? 0)), pageSize: 50,
  };
}

export interface ListableCampaign {
  name: string; platform: string; status: string; bucket: string; objective: string | null;
  startTime: Date | null; owners: string[]; budget: number | null; targetRoas: number | null; m: Metrics;
}

export function durationBucket(start: Date | null, now: Date): DurationBucket {
  if (!start) return "";
  const days = (now.getTime() - start.getTime()) / 86400000;
  return days < 7 ? "new" : days < 30 ? "month" : days < 90 ? "quarter" : "old";
}

const inTab = (status: string, tab: StatusTab) => tab === "all" || (tab === "active" ? status === "ACTIVE" : status === "PAUSED");

/** Filters except the status tab, so tab counts reflect the other filters. */
export function matchesFilters(c: ListableCampaign, q: ListQuery, now: Date): boolean {
  if (q.platform && c.platform !== q.platform) return false;
  if (q.q && !c.name.toLowerCase().includes(q.q.toLowerCase())) return false;
  if (q.type && c.bucket !== q.type) return false;
  if (q.objective && c.objective !== q.objective) return false;
  if (q.owner && !c.owners.includes(q.owner)) return false;
  if (q.duration && durationBucket(c.startTime, now) !== q.duration) return false;
  if (q.minSpend != null && c.m.spend < q.minSpend) return false;
  if (q.roas) {
    const r = c.m.roas;
    if (r == null) return false;
    if (q.roas === "below1" && !(r < 1)) return false;
    if (q.roas === "1to2" && !(r >= 1 && r < 2)) return false;
    if (q.roas === "above2" && !(r >= 2)) return false;
  }
  return true;
}

export function tabCounts(all: ListableCampaign[], q: ListQuery, now: Date) {
  const base = all.filter((c) => matchesFilters(c, q, now));
  return { all: base.length, active: base.filter((c) => c.status === "ACTIVE").length, paused: base.filter((c) => c.status === "PAUSED").length };
}

const SORTERS: Record<string, (c: ListableCampaign) => string | number | null> = {
  name: (c) => c.name.toLowerCase(), type: (c) => c.bucket, objective: (c) => c.objective ?? "", status: (c) => c.status, budget: (c) => c.budget, targetRoas: (c) => c.targetRoas,
  spend: (c) => c.m.spend, impressions: (c) => c.m.impressions, ctr: (c) => c.m.ctr, frequency: (c) => c.m.frequency,
  cartAdds: (c) => c.m.cartAdds, purchases: (c) => c.m.purchases, cpa: (c) => c.m.cpa, roas: (c) => c.m.roas,
};
export const SORTABLE = Object.keys(SORTERS);

/** Nulls always sort last, whichever direction. */
export function sortCampaigns<T extends ListableCampaign>(rows: T[], sort: string, desc: boolean): T[] {
  const get = SORTERS[sort] ?? SORTERS.spend!;
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if (x == null && y == null) return a.name.localeCompare(b.name);
    if (x == null) return 1;
    if (y == null) return -1;
    const d = x < y ? -1 : x > y ? 1 : 0;
    return d === 0 ? a.name.localeCompare(b.name) : desc ? -d : d;
  });
}

export function selectPage<T extends ListableCampaign>(all: T[], q: ListQuery, now: Date) {
  const filtered = all.filter((c) => matchesFilters(c, q, now) && inTab(c.status, q.tab));
  const sorted = sortCampaigns(filtered, q.sort, q.desc);
  const pages = Math.max(1, Math.ceil(sorted.length / q.pageSize));
  const page = Math.min(q.page, pages - 1);
  return { total: sorted.length, page, rows: sorted.slice(page * q.pageSize, (page + 1) * q.pageSize), filtered };
}
