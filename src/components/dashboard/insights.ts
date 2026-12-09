import type { MetricValues, PacingRow } from "@/lib/metrics/types";
import { formatInr } from "@/lib/format";

export interface Insight {
  id: string;
  tone: "good" | "bad" | "info";
  text: string;
  /** Where to look next. */
  href?: string;
  /** Higher = shown first. */
  score: number;
}

export interface InsightInput {
  current: MetricValues;
  previous?: MetricValues;
  pacing?: PacingRow[];
  indian?: boolean;
}

const num = (v: MetricValues | undefined, k: string): number | null => {
  const x = v?.[k];
  return typeof x === "number" && Number.isFinite(x) ? x : null;
};
const change = (cur: number | null, prev: number | null): number | null => (cur === null || prev === null || prev === 0 ? null : ((cur - prev) / Math.abs(prev)) * 100);

/** Plain-English highlights computed from the numbers already on screen. Pure; returns at most `max` (default 3), most important first. */
export function buildInsights({ current, previous, pacing, indian = true }: InsightInput, max = 3): Insight[] {
  const out: Insight[] = [];

  // Week-over-week style moves worth a look (only when there is a comparison).
  const moves: { key: string; name: string; up: boolean; href?: string }[] = [
    { key: "meta_roas", name: "Meta ROAS", up: true, href: "/campaigns" },
    { key: "google_roas", name: "Google ROAS", up: true, href: "/campaigns" },
    { key: "net_sales", name: "Sales", up: true },
    { key: "mer", name: "Blended ROAS (MER)", up: true },
    { key: "cpa", name: "Cost per order", up: false, href: "/campaigns" },
    { key: "rto_pct", name: "Returns (RTO)", up: false },
  ];
  for (const m of moves) {
    const d = change(num(current, m.key), num(previous, m.key));
    if (d === null || Math.abs(d) < 10) continue;
    const good = (d > 0) === m.up;
    out.push({
      id: `move-${m.key}`,
      tone: good ? "good" : "bad",
      text: `${m.name} ${d > 0 ? "rose" : "fell"} ${Math.abs(d).toFixed(0)}% compared with the earlier period.`,
      href: m.href,
      score: (good ? 40 : 60) + Math.min(Math.abs(d), 40),
    });
  }

  const spend = num(current, "ad_spend");
  const branding = num(current, "branding_spend");
  if (spend && branding !== null && spend > 0) {
    const share = (branding / spend) * 100;
    if (share >= 15) {
      out.push({ id: "branding-share", tone: "info", text: `Branding is ${share.toFixed(0)}% of your ad spend (${formatInr(branding, { compact: true, indian })}). It builds reach but is not tied to sales right away.`, href: "/campaigns", score: 50 + Math.min(share, 30) / 2 });
    }
  }

  const cod = num(current, "cod_pct");
  const rto = num(current, "rto_pct");
  if (cod !== null && rto !== null && cod >= 35 && rto >= 8) {
    out.push({ id: "cod-rto", tone: "bad", text: `${cod.toFixed(0)}% of orders are cash on delivery and ${rto.toFixed(1)}% come back as RTO. Nudging buyers to prepaid protects your margin.`, href: "/settings/data-filters", score: 55 + rto });
  }

  const total = pacing?.find((p) => p.platform === "TOTAL" && p.status !== "no_target");
  if (total && total.spendBudget) {
    if (total.status === "over") out.push({ id: "pace-over", tone: "bad", text: `You are on track to overspend this month's budget by ${formatInr(Math.max(total.projectedSpend - total.spendBudget, 0), { compact: true, indian })}.`, href: "/settings/targets", score: 75 });
    else if (total.status === "under") out.push({ id: "pace-under", tone: "info", text: "Spend is running behind this month's budget. There is room to scale what works.", href: "/settings/targets", score: 45 });
    else out.push({ id: "pace-ok", tone: "good", text: "This month's spend is on track with your budget.", score: 30 });
  }

  const ordersNow = num(current, "orders");
  if (out.length === 0 && ordersNow !== null) out.push({ id: "steady", tone: "info", text: "Nothing unusual in this period. Numbers are steady.", score: 1 });

  return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, max);
}
