/** Pure breakdown maths: no DB. Unit-tested. */
export const DIMENSIONS = ["AUDIENCE", "REGION", "KEYWORD", "SEARCH_TERM"] as const;
export type BreakdownDimension = (typeof DIMENSIONS)[number];

export interface RawBreakdown {
  platform: "META" | "GOOGLE";
  key: string;
  label: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

export interface BreakdownRow extends RawBreakdown {
  id: string;
  roas: number | null;
  cpa: number | null;
  ctr: number | null;
  wasted: boolean;
}

export const DEFAULT_WASTED_SPEND_INR = 500;

export function decorate(rows: RawBreakdown[], wastedAboveInr: number): BreakdownRow[] {
  return rows.map((r) => ({
    ...r,
    id: `${r.platform}:${r.key}`,
    roas: r.spend > 0 ? r.revenue / r.spend : null,
    cpa: r.conversions > 0 ? r.spend / r.conversions : null,
    ctr: r.impressions > 0 ? r.clicks / r.impressions : null,
    wasted: isWasted(r, wastedAboveInr),
  }));
}

/** Wasted = spent more than the threshold with no conversions at all. */
export function isWasted(r: { spend: number; conversions: number }, wastedAboveInr: number): boolean {
  return r.spend > wastedAboveInr && r.conversions <= 0;
}

export function parseWastedThreshold(raw: string | undefined): number {
  const n = Number(raw);
  return raw !== undefined && raw !== "" && Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.round(n) : DEFAULT_WASTED_SPEND_INR;
}

const NOUN: Record<BreakdownDimension, string> = { AUDIENCE: "audience group", REGION: "region", KEYWORD: "keyword", SEARCH_TERM: "search term" };
export const DIMENSION_LABEL: Record<BreakdownDimension, string> = { AUDIENCE: "Audience", REGION: "Region", KEYWORD: "Keyword", SEARCH_TERM: "Search term" };

function inr(n: number): string {
  return "Rs " + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n));
}

/** One plain-English line, computed from the rows. */
export function insightLine(dimension: BreakdownDimension, rows: BreakdownRow[], wastedAboveInr: number): string {
  const noun = NOUN[dimension];
  const spendRows = rows.filter((r) => r.spend > 0);
  if (!spendRows.length) return `No ${noun} spend in this period.`;
  const total = spendRows.reduce((s, r) => s + r.spend, 0);
  const parts: string[] = [];
  const withRoas = spendRows.filter((r) => r.roas !== null && r.spend >= wastedAboveInr);
  const best = [...withRoas].sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0))[0];
  if (best && (best.roas ?? 0) > 0) parts.push(`Best ${noun}: ${best.label} returns ${(best.roas ?? 0).toFixed(1)}x on ${inr(best.spend)}.`);
  const wasted = spendRows.filter((r) => r.wasted);
  if (wasted.length) {
    const w = wasted.reduce((s, r) => s + r.spend, 0);
    parts.push(`${wasted.length} ${noun}${wasted.length > 1 ? "s" : ""} spent ${inr(w)} (${Math.round((w / total) * 100)}% of spend) with no sales.`);
  } else {
    parts.push(`No ${noun} has spent over ${inr(wastedAboveInr)} without a sale.`);
  }
  return parts.join(" ");
}
