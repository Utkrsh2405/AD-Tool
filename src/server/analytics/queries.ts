import { Prisma, type Platform, type SpendCategory } from "@prisma/client";
import { db } from "@/server/db";
import type { DashboardFilters } from "@/lib/metrics/types";
import { dateToDay, dayToDate } from "./filters";
import type { Base } from "./derive";

const num = (v: Prisma.Decimal | bigint | number | null | undefined): number => (v == null ? 0 : Number(v));

export function orderWhere(storeIds: string[], from: string, to: string, f: Pick<DashboardFilters, "excludeFlagged" | "payment">) {
  const where: Prisma.OrderWhereInput = {
    storeId: { in: storeIds },
    orderDateIst: { gte: dayToDate(from), lte: dayToDate(to) },
  };
  if (f.excludeFlagged) where.isExcluded = false;
  if (f.payment === "COD") where.paymentMode = "COD";
  if (f.payment === "PREPAID") where.paymentMode = "PREPAID";
  return where;
}

/**
 * Per-day order-side base sums (org-tz calendar days). GST view 'incl' adds taxAmount to net_sales.
 * RTO = any rtoStatus other than NONE; rto_net_sales = net sales of RTO_DELIVERED only.
 */
export async function fetchOrderDaily(
  storeIds: string[], from: string, to: string, f: DashboardFilters,
): Promise<Map<string, Partial<Base>>> {
  const out = new Map<string, Partial<Base>>();
  if (!storeIds.length) return out;
  const where = orderWhere(storeIds, from, to, f);
  const [groups, items] = await Promise.all([
    db.order.groupBy({
      by: ["orderDateIst", "paymentMode", "rtoStatus", "isNewCustomer"],
      where,
      _count: { _all: true },
      _sum: { grossSales: true, discounts: true, refunds: true, shipping: true, taxAmount: true, netSales: true },
    }),
    fetchLineItemDaily(storeIds, from, to, f),
  ]);
  const incl = f.gstView === "incl";
  for (const g of groups) {
    const day = dateToDay(g.orderDateIst);
    const b = out.get(day) ?? {};
    const add = (k: keyof Base, v: number) => { b[k] = (b[k] ?? 0) + v; };
    const n = g._count._all;
    const tax = num(g._sum.taxAmount);
    const net = num(g._sum.netSales) + (incl ? tax : 0);
    add("orders", n);
    add("gross_sales", num(g._sum.grossSales));
    add("discounts", num(g._sum.discounts));
    add("refunds", num(g._sum.refunds));
    add("shipping", num(g._sum.shipping));
    add("tax_gst", tax);
    add("net_sales", net);
    if (g.isNewCustomer) add("new_customers", n);
    if (g.paymentMode === "COD") add("cod_orders", n);
    if (g.paymentMode === "PREPAID") add("prepaid_orders", n);
    if (g.rtoStatus !== "NONE") add("rto_orders", n);
    if (g.rtoStatus === "RTO_DELIVERED") add("rto_net_sales", net);
    out.set(day, b);
  }
  for (const [day, v] of items) {
    const b = out.get(day) ?? {};
    b.units = v.units;
    b.cogs = v.cogs;
    out.set(day, b);
  }
  return out;
}

/** Units and COGS (unit cost x quantity; null cost counts as 0) per day via one raw join. */
async function fetchLineItemDaily(storeIds: string[], from: string, to: string, f: DashboardFilters) {
  const rows = await db.$queryRaw<{ d: Date; units: bigint | null; cogs: Prisma.Decimal | null }[]>(Prisma.sql`
    SELECT o."orderDateIst" AS d, SUM(li."quantity") AS units, SUM(COALESCE(li."cogs", 0) * li."quantity") AS cogs
    FROM "OrderLineItem" li
    JOIN "Order" o ON o."id" = li."orderId"
    WHERE o."storeId" IN (${Prisma.join(storeIds)})
      AND o."orderDateIst" >= ${dayToDate(from)} AND o."orderDateIst" <= ${dayToDate(to)}
      ${f.excludeFlagged ? Prisma.sql`AND o."isExcluded" = false` : Prisma.empty}
      ${f.payment === "ALL" ? Prisma.empty : Prisma.sql`AND o."paymentMode"::text = ${f.payment}`}
    GROUP BY o."orderDateIst"`);
  return new Map(rows.map((r) => [dateToDay(r.d), { units: num(r.units), cogs: num(r.cogs) }]));
}

export interface AdRow {
  date: string;
  platform: Platform;
  category: SpendCategory;
  spend: number;
  spendGst: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
}

/**
 * Campaign-level insight rows grouped by day+platform+category. level=CAMPAIGN only, so ad-set/ad/product rows
 * are never double counted. Ad days are ad-account-tz days, joined to order days by calendar string.
 */
export async function fetchAdRows(orgId: string, from: string, to: string): Promise<AdRow[]> {
  const [groups, campaigns] = await Promise.all([
    db.insightDaily.groupBy({
      by: ["date", "platform", "adAccountId", "campaignExtId"],
      where: { orgId, level: "CAMPAIGN", date: { gte: dayToDate(from), lte: dayToDate(to) } },
      _sum: {
        spend: true, spendInrGst: true, impressions: true, reach: true, clicks: true,
        linkClicks: true, purchases: true, purchaseValue: true,
      },
    }),
    db.campaign.findMany({
      where: { adAccount: { orgId } },
      select: { adAccountId: true, externalId: true, spendCategory: true },
    }),
  ]);
  const cat = new Map(campaigns.map((c) => [`${c.adAccountId}:${c.externalId}`, c.spendCategory]));
  const merged = new Map<string, AdRow>();
  for (const g of groups) {
    const category = (g.campaignExtId && cat.get(`${g.adAccountId}:${g.campaignExtId}`)) || "UNCATEGORIZED";
    const date = dateToDay(g.date);
    const key = `${date}|${g.platform}|${category}`;
    const r = merged.get(key) ?? {
      date, platform: g.platform, category, spend: 0, spendGst: 0, impressions: 0, reach: 0, clicks: 0,
      linkClicks: 0, purchases: 0, purchaseValue: 0,
    };
    r.spend += num(g._sum.spend);
    r.spendGst += num(g._sum.spendInrGst);
    r.impressions += num(g._sum.impressions);
    r.reach += num(g._sum.reach);
    r.clicks += num(g._sum.clicks);
    r.linkClicks += num(g._sum.linkClicks);
    r.purchases += num(g._sum.purchases);
    r.purchaseValue += num(g._sum.purchaseValue);
    merged.set(key, r);
  }
  return [...merged.values()];
}

/** Ad-side base sums for one day's rows, restricted to platforms/categories. performance/branding/retention ignore `categories`. */
export function adBase(
  rows: AdRow[], gst: "excl" | "incl", platforms: string[], categories: string[],
): Partial<Base> {
  const b: Partial<Base> = {};
  const add = (k: keyof Base, v: number) => { b[k] = (b[k] ?? 0) + v; };
  for (const r of rows) {
    if (!platforms.includes(r.platform)) continue;
    const spend = gst === "incl" ? r.spendGst : r.spend;
    if (r.category === "PERFORMANCE") add("performance_spend", spend);
    if (r.category === "BRANDING") add("branding_spend", spend);
    if (r.category === "RETENTION") add("retention_spend", spend);
    if (!categories.includes(r.category)) continue;
    add("ad_spend", spend);
    add(r.platform === "META" ? "meta_spend" : "google_spend", spend);
    add("impressions", r.impressions);
    add("reach", r.reach);
    add("clicks", r.clicks);
    add("link_clicks", r.linkClicks);
    add("pv_total", r.purchaseValue);
    add(r.platform === "META" ? "meta_pv" : "google_pv", r.purchaseValue);
    add(r.platform === "META" ? "meta_purchases" : "google_purchases", r.purchases);
  }
  return b;
}
