import { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { addDays, dateToDay, dayToDate } from "@/server/analytics/filters";
import { num, STANDARD_NOTES, type Cell, type Col, type RangeInput, type ReportDoc } from "./data";

export interface SkuRow { sku: string; title: string; units: number; orders: number; net: number; sharePct: number; googleSpend: number | null }
export interface ShoppingRow { productId: string; spend: number; clicks: number; purchases: number; value: number; roas: number | null }
export interface FatigueRow {
  creative: string; spend: number; freqBefore: number; freqNow: number; ctrBefore: number; ctrNow: number; ctrDrop: number;
}
export interface WastedRow { level: "Campaign" | "Ad set"; platform: string; name: string; spend: number; clicks: number; impressions: number }
export interface MatrixData {
  range: RangeInput;
  wasteThreshold: number;
  skus: SkuRow[];
  shopping: ShoppingRow[];
  fatigue: FatigueRow[];
  wasted: WastedRow[];
}

export interface DayAdRow { id: string; date: string; impressions: number; clicks: number; spend: number; frequency: number | null }

/**
 * Ad fatigue = in the last 14 days (ending `end`), comparing the first 7 days with the last 7 days:
 * frequency rose >= 10% AND CTR fell >= 10%, with at least 1,000 impressions in each half. Pure.
 */
export type FatigueCalc = Omit<FatigueRow, "creative"> & { id: string };
export function detectFatigue(rows: DayAdRow[], end: string): FatigueCalc[] {
  const mid = addDays(end, -6);
  const start = addDays(end, -13);
  type Acc = { imp: number; clk: number; fImp: number; fSum: number };
  const acc = new Map<string, { a: Acc; b: Acc; spend: number }>();
  const blank = (): Acc => ({ imp: 0, clk: 0, fImp: 0, fSum: 0 });
  for (const r of rows) {
    if (r.date < start || r.date > end) continue;
    const e = acc.get(r.id) ?? { a: blank(), b: blank(), spend: 0 };
    const h = r.date < mid ? e.a : e.b;
    h.imp += r.impressions;
    h.clk += r.clicks;
    if (r.frequency != null) { h.fImp += r.impressions; h.fSum += r.frequency * r.impressions; }
    e.spend += r.spend;
    acc.set(r.id, e);
  }
  const out: FatigueCalc[] = [];
  for (const [id, e] of acc) {
    if (e.a.imp < 1000 || e.b.imp < 1000 || !e.a.fImp || !e.b.fImp) continue;
    const ctrBefore = e.a.clk / e.a.imp;
    const ctrNow = e.b.clk / e.b.imp;
    const freqBefore = e.a.fSum / e.a.fImp;
    const freqNow = e.b.fSum / e.b.fImp;
    if (!ctrBefore || !freqBefore) continue;
    const ctrDrop = (ctrBefore - ctrNow) / ctrBefore;
    if (freqNow >= freqBefore * 1.1 && ctrDrop >= 0.1) out.push({ id, spend: e.spend, freqBefore, freqNow, ctrBefore, ctrNow, ctrDrop });
  }
  return out.sort((x, y) => y.ctrDrop - x.ctrDrop);
}

async function skuRows(orgId: string, r: RangeInput): Promise<SkuRow[]> {
  const stores = await db.store.findMany({ where: { orgId }, select: { id: true } });
  if (!stores.length) return [];
  const rows = await db.$queryRaw<{ k: string; title: string; units: bigint | null; orders: bigint; net: Prisma.Decimal | null }[]>(Prisma.sql`
    SELECT COALESCE(NULLIF(li."sku", ''), li."title") AS k, MAX(li."title") AS title, SUM(li."quantity") AS units,
           COUNT(DISTINCT o."id") AS orders, SUM(li."price" * li."quantity" - li."discount") AS net
    FROM "OrderLineItem" li JOIN "Order" o ON o."id" = li."orderId"
    WHERE o."storeId" IN (${Prisma.join(stores.map((s) => s.id))}) AND o."isExcluded" = false
      AND o."orderDateIst" >= ${dayToDate(r.from)} AND o."orderDateIst" <= ${dayToDate(r.to)}
    GROUP BY 1 ORDER BY net DESC NULLS LAST LIMIT 25`);
  const total = rows.reduce((s, x) => s + num(x.net), 0);
  return rows.map((x) => ({
    sku: x.k, title: x.title, units: num(x.units), orders: num(x.orders), net: num(x.net),
    sharePct: total ? num(x.net) / total : 0, googleSpend: null,
  }));
}

async function shoppingRows(orgId: string, r: RangeInput): Promise<ShoppingRow[]> {
  const g = await db.insightDaily.groupBy({
    by: ["productExtId"],
    where: { orgId, productExtId: { not: null }, date: { gte: dayToDate(r.from), lte: dayToDate(r.to) } },
    _sum: { spend: true, clicks: true, purchases: true, purchaseValue: true },
    orderBy: { _sum: { spend: "desc" } },
    take: 25,
  });
  return g.map((x) => {
    const spend = num(x._sum.spend);
    const value = num(x._sum.purchaseValue);
    return { productId: x.productExtId ?? "", spend, clicks: num(x._sum.clicks), purchases: num(x._sum.purchases), value, roas: spend ? value / spend : null };
  });
}

async function fatigueRows(orgId: string, end: string): Promise<FatigueRow[]> {
  const raw = await db.insightDaily.findMany({
    where: { orgId, level: "AD", creativeExtId: { not: null }, date: { gte: dayToDate(addDays(end, -13)), lte: dayToDate(end) } },
    select: { creativeExtId: true, date: true, impressions: true, clicks: true, spend: true, frequency: true },
  });
  const rows: DayAdRow[] = raw.map((x) => ({
    id: x.creativeExtId ?? "", date: dateToDay(x.date), impressions: num(x.impressions), clicks: num(x.clicks),
    spend: num(x.spend), frequency: x.frequency == null ? null : num(x.frequency),
  }));
  const top = detectFatigue(rows, end).slice(0, 25);
  const accounts = await db.adAccount.findMany({ where: { orgId }, select: { id: true } });
  const names = top.length
    ? await db.adCreative.findMany({
        where: { externalId: { in: top.map((t) => t.id) }, adAccountId: { in: accounts.map((a) => a.id) } },
        select: { externalId: true, name: true, headline: true },
      })
    : [];
  const nm = new Map(names.map((n) => [n.externalId, n.name || n.headline || n.externalId]));
  return top.map(({ id, ...rest }) => ({ creative: nm.get(id) ?? id, ...rest }));
}

async function wastedRows(orgId: string, r: RangeInput, threshold: number): Promise<WastedRow[]> {
  const g = await db.insightDaily.groupBy({
    by: ["level", "platform", "adAccountId", "entityExtId"],
    where: { orgId, level: { in: ["CAMPAIGN", "ADSET"] }, date: { gte: dayToDate(r.from), lte: dayToDate(r.to) } },
    _sum: { spend: true, purchases: true, clicks: true, impressions: true },
  });
  const bad = g.filter((x) => num(x._sum.spend) >= threshold && num(x._sum.purchases) === 0);
  if (!bad.length) return [];
  const ids = bad.map((x) => x.entityExtId);
  const accounts = (await db.adAccount.findMany({ where: { orgId }, select: { id: true } })).map((a) => a.id);
  const [camps, sets] = await Promise.all([
    db.campaign.findMany({ where: { adAccountId: { in: accounts }, externalId: { in: ids } }, select: { adAccountId: true, externalId: true, name: true } }),
    db.adSet.findMany({ where: { campaign: { adAccountId: { in: accounts } }, externalId: { in: ids } }, select: { externalId: true, name: true, campaign: { select: { adAccountId: true } } } }),
  ]);
  const cn = new Map(camps.map((c) => [`${c.adAccountId}:${c.externalId}`, c.name]));
  const sn = new Map(sets.map((s) => [`${s.campaign.adAccountId}:${s.externalId}`, s.name]));
  return bad
    .map((x): WastedRow => ({
      level: x.level === "CAMPAIGN" ? "Campaign" : "Ad set",
      platform: x.platform === "META" ? "Meta" : "Google",
      name: (x.level === "CAMPAIGN" ? cn : sn).get(`${x.adAccountId}:${x.entityExtId}`) ?? x.entityExtId,
      spend: num(x._sum.spend), clicks: num(x._sum.clicks), impressions: num(x._sum.impressions),
    }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 50);
}

export async function buildProductCreativeMatrix(orgId: string, range: RangeInput, opts: { wasteThreshold?: number } = {}): Promise<MatrixData> {
  const wasteThreshold = opts.wasteThreshold ?? 2000;
  const [skus, shopping, fatigue, wasted] = await Promise.all([
    skuRows(orgId, range), shoppingRows(orgId, range), fatigueRows(orgId, range.to), wastedRows(orgId, range, wasteThreshold),
  ]);
  // Only an exact SKU = Merchant product id match is shown; we never guess an attribution.
  const spendById = new Map(shopping.map((s) => [s.productId, s.spend]));
  for (const s of skus) s.googleSpend = spendById.get(s.sku) ?? null;
  return { range, wasteThreshold, skus, shopping, fatigue, wasted };
}

/** Row interfaces have no index signature; cells are all string/number/null. */
const asRows = (r: object[]) => r as unknown as Record<string, Cell>[];
const t = (key: string, label: string, type: Col["type"] = "text"): Col => ({ key, label, type });

export function matrixToDoc(d: MatrixData, generatedAt: string): ReportDoc {
  return {
    kind: "PRODUCT_CREATIVE_MATRIX",
    title: "Product & Creative Performance Matrix",
    subtitle: `${d.range.from} to ${d.range.to}`,
    from: d.range.from,
    to: d.range.to,
    generatedAt,
    notes: [
      ...STANDARD_NOTES,
      ["Ad spend per SKU", "Shown only where a Google Shopping product id exactly matches the SKU. Meta and campaign spend is not split by SKU, so nothing is estimated."],
      ["Ad fatigue", "Creatives whose frequency rose 10%+ and CTR fell 10%+ comparing the last 7 days with the 7 days before (minimum 1,000 impressions each)."],
      ["Wasted spend", `Campaigns and ad sets that spent Rs ${d.wasteThreshold}+ in the range with zero reported purchases.`],
    ],
    tables: [
      { title: "Top-converting products", columns: [t("sku", "SKU / product"), t("title", "Name"), t("units", "Units", "int"), t("orders", "Orders", "int"), t("net", "Net sales", "inr"), t("sharePct", "Share of sales", "pct"), t("googleSpend", "Google Shopping spend (matched SKU)", "inr")], rows: asRows(d.skus) },
      { title: "Google Shopping spend by product", columns: [t("productId", "Product id"), t("spend", "Spend", "inr"), t("clicks", "Clicks", "int"), t("purchases", "Purchases", "dec"), t("value", "Conversion value", "inr"), t("roas", "ROAS", "x")], rows: asRows(d.shopping) },
      { title: "Ad fatigue watchlist", columns: [t("creative", "Creative"), t("spend", "Spend (14d)", "inr"), t("freqBefore", "Frequency before", "dec"), t("freqNow", "Frequency now", "dec"), t("ctrBefore", "CTR before", "pct"), t("ctrNow", "CTR now", "pct"), t("ctrDrop", "CTR drop", "pct")], rows: asRows(d.fatigue) },
      { title: "Wasted spend (no purchases)", columns: [t("level", "Level"), t("platform", "Platform"), t("name", "Name"), t("spend", "Spend", "inr"), t("clicks", "Clicks", "int"), t("impressions", "Impressions", "int")], rows: asRows(d.wasted) },
    ],
  };
}
