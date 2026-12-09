import { db } from "@/server/db";
import { getOverview } from "@/server/analytics";
import { dateToDay, dayToDate } from "@/server/analytics/filters";
import { fin, num, reportFilters, STANDARD_NOTES, type Cell, type Col, type RangeInput, type ReportDoc } from "./data";

export interface DsrRow {
  date: string;
  metaSpend: number; googleSpend: number;
  performanceSpend: number; brandingSpend: number; retentionSpend: number; adSpend: number;
  orders: number; gross: number; discounts: number; refunds: number; net: number;
  mer: number | null; performanceMer: number | null; codPct: number | null; rtoPct: number | null;
  mtdNet: number; mtdSpend: number; mtdTarget: number | null; paceVsTarget: number | null;
}
export interface DsrData {
  range: RangeInput;
  rows: DsrRow[];
  total: Omit<DsrRow, "date" | "mtdNet" | "mtdSpend" | "mtdTarget" | "paceVsTarget">;
  hasTarget: boolean;
}

const daysIn = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate();

/** Daily Sales Report. Every number comes from getOverview so it matches the dashboard exactly. */
export async function buildDsr(orgId: string, range: RangeInput): Promise<DsrData> {
  const ov = await getOverview(orgId, reportFilters(range));
  const months = [...new Set(ov.series.map((p) => `${p.date.slice(0, 7)}-01`))];
  const targets = await db.target.findMany({
    where: { orgId, platform: null, month: { in: months.map(dayToDate) } },
    select: { month: true, revenueTarget: true },
  });
  const tgt = new Map(targets.map((t) => [dateToDay(t.month), t.revenueTarget == null ? null : num(t.revenueTarget)]));

  // If the range starts mid-month, seed month-to-date with the days from the 1st up to the day before the range.
  const firstMonth = ov.series[0]?.date.slice(0, 7);
  let seedNet = 0;
  let seedSpend = 0;
  const monthStart = firstMonth ? `${firstMonth}-01` : null;
  if (firstMonth && monthStart && range.from > monthStart && range.from.slice(0, 7) === firstMonth) {
    const prevDay = dateToDay(new Date(dayToDate(range.from).getTime() - 86_400_000));
    const pre = await getOverview(orgId, reportFilters({ from: monthStart, to: prevDay }));
    seedNet = num(pre.current.net_sales);
    seedSpend = num(pre.current.ad_spend);
  }
  let curMonth = "";
  let mtdNet = 0;
  let mtdSpend = 0;
  const rows: DsrRow[] = ov.series.map((p) => {
    const v = p.values;
    const month = p.date.slice(0, 7);
    if (month !== curMonth) {
      const first = curMonth === "";
      curMonth = month; mtdNet = first ? seedNet : 0; mtdSpend = first ? seedSpend : 0;
    }
    mtdNet += num(v.net_sales);
    mtdSpend += num(v.ad_spend);
    const target = tgt.get(`${month}-01`) ?? null;
    // Straight-line pace: the monthly revenue target spread evenly over the days of the month.
    const mtdTarget = target == null ? null : (target * Number(p.date.slice(8, 10))) / daysIn(p.date);
    return {
      date: p.date,
      metaSpend: num(v.meta_spend), googleSpend: num(v.google_spend),
      performanceSpend: num(v.performance_spend), brandingSpend: num(v.branding_spend), retentionSpend: num(v.retention_spend),
      adSpend: num(v.ad_spend),
      orders: num(v.orders), gross: num(v.gross_sales), discounts: num(v.discounts), refunds: num(v.refunds), net: num(v.net_sales),
      mer: fin(v.mer), performanceMer: fin(v.performance_mer), codPct: fin(v.cod_pct), rtoPct: fin(v.rto_pct),
      mtdNet, mtdSpend, mtdTarget, paceVsTarget: mtdTarget ? mtdNet / mtdTarget : null,
    };
  });
  const c = ov.current;
  return {
    range,
    rows,
    hasTarget: rows.some((r) => r.mtdTarget != null),
    total: {
      metaSpend: num(c.meta_spend), googleSpend: num(c.google_spend), performanceSpend: num(c.performance_spend),
      brandingSpend: num(c.branding_spend), retentionSpend: num(c.retention_spend), adSpend: num(c.ad_spend),
      orders: num(c.orders), gross: num(c.gross_sales), discounts: num(c.discounts), refunds: num(c.refunds), net: num(c.net_sales),
      mer: fin(c.mer), performanceMer: fin(c.performance_mer), codPct: fin(c.cod_pct), rtoPct: fin(c.rto_pct),
    },
  };
}

const COLS: Col[] = [
  { key: "date", label: "Date", type: "date" },
  { key: "metaSpend", label: "Meta spend", type: "inr" },
  { key: "googleSpend", label: "Google spend", type: "inr" },
  { key: "performanceSpend", label: "Performance spend", type: "inr" },
  { key: "brandingSpend", label: "Branding spend", type: "inr" },
  { key: "retentionSpend", label: "Retention spend", type: "inr" },
  { key: "adSpend", label: "Total ad spend", type: "inr" },
  { key: "orders", label: "Orders", type: "int" },
  { key: "gross", label: "Gross revenue", type: "inr" },
  { key: "discounts", label: "Discounts", type: "inr" },
  { key: "refunds", label: "Refunds", type: "inr" },
  { key: "net", label: "Net revenue", type: "inr" },
  { key: "mer", label: "MER", type: "x" },
  { key: "performanceMer", label: "Performance MER", type: "x" },
  { key: "codPct", label: "COD %", type: "pct" },
  { key: "rtoPct", label: "RTO %", type: "pct" },
  { key: "mtdNet", label: "Month-to-date net revenue", type: "inr" },
  { key: "mtdSpend", label: "Month-to-date ad spend", type: "inr" },
  { key: "mtdTarget", label: "Target pace to date", type: "inr" },
  { key: "paceVsTarget", label: "Pacing vs target", type: "pct" },
];

export function dsrToDoc(d: DsrData, generatedAt: string): ReportDoc {
  const cols = d.hasTarget ? COLS : COLS.filter((c) => c.key !== "mtdTarget" && c.key !== "paceVsTarget");
  const rows: Record<string, Cell>[] = d.rows.map((r) => ({ ...r }));
  rows.push({ date: "Total", ...d.total, mtdNet: null, mtdSpend: null, mtdTarget: null, paceVsTarget: null });
  return {
    kind: "DSR",
    title: "Daily Sales Report",
    subtitle: `${d.range.from} to ${d.range.to}`,
    from: d.range.from,
    to: d.range.to,
    generatedAt,
    notes: [
      ...STANDARD_NOTES,
      ["MER", "Net revenue divided by total ad spend. Performance MER uses performance spend only."],
      ["Pacing", d.hasTarget ? "Target pace spreads your monthly revenue target evenly across the month." : "Set a monthly revenue target in Settings to see pacing."],
    ],
    tables: [{ title: "Day by day", columns: cols, rows }],
  };
}
