import { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { getOverview } from "@/server/analytics";
import { addDays, dayToDate, shiftMonths, todayIn } from "@/server/analytics/filters";
import { fin, num, relChange, reportFilters, STANDARD_NOTES, type Cell, type Col, type RangeInput, type ReportDoc } from "./data";

export interface MomMonth {
  month: string; // YYYY-MM
  from: string;
  to: string;
  partial: boolean;
  net: number | null; orders: number | null; aov: number | null; spend: number | null;
  mer: number | null; cac: number | null; newPct: number | null;
}
export interface TrendRow { label: string; total: number; byMonth: Record<string, number> }
export interface MomData { months: MomMonth[]; products: TrendRow[]; creatives: TrendRow[] }

/** The last `count` calendar months ending with the month of `today` (the current month is partial). */
export function monthWindows(today: string, count: number): { month: string; from: string; to: string; partial: boolean }[] {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const from = shiftMonths(thisMonth, -i);
    const nextFrom = shiftMonths(from, 1);
    const partial = i === 0;
    out.push({ month: from.slice(0, 7), from, to: partial ? today : addDays(nextFrom, -1), partial });
  }
  return out;
}

async function loadMonths(orgId: string, wins: ReturnType<typeof monthWindows>): Promise<MomMonth[]> {
  const out: MomMonth[] = [];
  for (let i = 0; i < wins.length; i += 3) {
    const batch = await Promise.all(wins.slice(i, i + 3).map((w) => getOverview(orgId, reportFilters(w))));
    batch.forEach((ov, j) => {
      const c = ov.current;
      const w = wins[i + j];
      out.push({
        ...w,
        net: fin(c.net_sales), orders: fin(c.orders), aov: fin(c.aov), spend: fin(c.ad_spend),
        mer: fin(c.mer), cac: fin(c.cac), newPct: fin(c.new_customer_pct),
      });
    });
  }
  return out;
}

async function productTrends(orgId: string, from: string, to: string, months: string[]): Promise<TrendRow[]> {
  const stores = await db.store.findMany({ where: { orgId }, select: { id: true } });
  if (!stores.length) return [];
  const rows = await db.$queryRaw<{ m: string; k: string; title: string; net: Prisma.Decimal | null }[]>(Prisma.sql`
    SELECT to_char(o."orderDateIst", 'YYYY-MM') AS m, COALESCE(NULLIF(li."sku", ''), li."title") AS k,
           MAX(li."title") AS title, SUM(li."price" * li."quantity" - li."discount") AS net
    FROM "OrderLineItem" li JOIN "Order" o ON o."id" = li."orderId"
    WHERE o."storeId" IN (${Prisma.join(stores.map((s) => s.id))}) AND o."isExcluded" = false
      AND o."orderDateIst" >= ${dayToDate(from)} AND o."orderDateIst" <= ${dayToDate(to)}
    GROUP BY 1, 2`);
  return pivot(rows.map((r) => ({ m: r.m, key: r.k, label: r.title, v: num(r.net) })), months);
}

async function creativeTrends(orgId: string, from: string, to: string, months: string[]): Promise<TrendRow[]> {
  const rows = await db.$queryRaw<{ m: string; k: string; spend: Prisma.Decimal | null }[]>(Prisma.sql`
    SELECT to_char("date", 'YYYY-MM') AS m, "creativeExtId" AS k, SUM("spend") AS spend
    FROM "InsightDaily"
    WHERE "orgId" = ${orgId} AND "level" = 'AD' AND "creativeExtId" IS NOT NULL
      AND "date" >= ${dayToDate(from)} AND "date" <= ${dayToDate(to)}
    GROUP BY 1, 2`);
  const trend = pivot(rows.map((r) => ({ m: r.m, key: r.k, label: r.k, v: num(r.spend) })), months);
  const ids = trend.map((t) => t.label);
  const names = ids.length
    ? await db.adCreative.findMany({
        where: { externalId: { in: ids }, adAccountId: { in: (await db.adAccount.findMany({ where: { orgId }, select: { id: true } })).map((a) => a.id) } },
        select: { externalId: true, name: true, headline: true },
      })
    : [];
  const nm = new Map(names.map((n) => [n.externalId, n.name || n.headline || n.externalId]));
  return trend.map((t) => ({ ...t, label: nm.get(t.label) ?? t.label }));
}

/** Top 10 entities by total over all months, each with a per-month value. Pure. */
export function pivot(rows: { m: string; key: string; label: string; v: number }[], months: string[]): TrendRow[] {
  const map = new Map<string, TrendRow>();
  for (const r of rows) {
    if (!months.includes(r.m)) continue;
    const t = map.get(r.key) ?? { label: r.label, total: 0, byMonth: {} };
    t.total += r.v;
    t.byMonth[r.m] = (t.byMonth[r.m] ?? 0) + r.v;
    map.set(r.key, t);
  }
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 10);
}

export async function buildMomExecutive(orgId: string, opts: { months?: number } = {}): Promise<MomData> {
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const count = Math.min(12, Math.max(2, opts.months ?? 6));
  const wins = monthWindows(todayIn(org?.timezone ?? "Asia/Kolkata"), count);
  const keys = wins.map((w) => w.month);
  const [months, products, creatives] = await Promise.all([
    loadMonths(orgId, wins),
    productTrends(orgId, wins[0].from, wins[wins.length - 1].to, keys),
    creativeTrends(orgId, wins[0].from, wins[wins.length - 1].to, keys),
  ]);
  return { months, products, creatives };
}

const MOM_COLS: Col[] = [
  { key: "month", label: "Month", type: "text" },
  { key: "net", label: "Net sales", type: "inr" },
  { key: "net_d", label: "Net sales MoM", type: "pct" },
  { key: "orders", label: "Orders", type: "int" },
  { key: "orders_d", label: "Orders MoM", type: "pct" },
  { key: "aov", label: "AOV", type: "inr" },
  { key: "aov_d", label: "AOV MoM", type: "pct" },
  { key: "spend", label: "Ad spend", type: "inr" },
  { key: "spend_d", label: "Ad spend MoM", type: "pct" },
  { key: "mer", label: "MER", type: "x" },
  { key: "mer_d", label: "MER MoM", type: "pct" },
  { key: "cac", label: "CAC", type: "inr" },
  { key: "cac_d", label: "CAC MoM", type: "pct" },
  { key: "newPct", label: "New customer %", type: "pct" },
  { key: "newPct_d", label: "New customer % MoM", type: "pct" },
];

export function momTable(months: MomMonth[]): Record<string, Cell>[] {
  const keys = ["net", "orders", "aov", "spend", "mer", "cac", "newPct"] as const;
  return months.map((m, i) => {
    const row: Record<string, Cell> = { month: m.partial ? `${m.month} (so far)` : m.month };
    for (const k of keys) {
      row[k] = m[k];
      row[`${k}_d`] = i === 0 ? null : relChange(m[k], months[i - 1][k]);
    }
    return row;
  });
}

function trendTable(title: string, rows: TrendRow[], months: string[], firstLabel: string, note: string): ReportDoc["tables"][number] {
  const columns: Col[] = [
    { key: "label", label: firstLabel, type: "text" },
    ...months.map((m): Col => ({ key: m, label: m, type: "inr" })),
    { key: "total", label: "Total", type: "inr" },
  ];
  return { title, columns, note, rows: rows.map((r) => ({ label: r.label, ...Object.fromEntries(months.map((m) => [m, r.byMonth[m] ?? 0])), total: r.total })) };
}

export function momToDoc(d: MomData, range: RangeInput, generatedAt: string): ReportDoc {
  const keys = d.months.map((m) => m.month);
  return {
    kind: "MOM_EXECUTIVE",
    title: "Month-over-Month Executive View",
    subtitle: `${keys[0]} to ${keys[keys.length - 1]}`,
    from: range.from,
    to: range.to,
    generatedAt,
    notes: [
      ...STANDARD_NOTES,
      ["MoM", "Change versus the previous month, as a percentage. The current month is partial, so compare it with care."],
      ["Products", "Top 10 by line value (price x quantity less line discount) across all months shown."],
      ["Creatives", "Top 10 by ad spend. Creative names come from your ad accounts."],
    ],
    tables: [
      { title: "Month over month", columns: MOM_COLS, rows: momTable(d.months) },
      trendTable("Top 10 products (net sales by month)", d.products, keys, "Product", "Line value after discounts."),
      trendTable("Top 10 creatives (ad spend by month)", d.creatives, keys, "Creative", "Spend by creative."),
    ],
  };
}
