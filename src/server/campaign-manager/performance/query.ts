import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { dateToDay, dayToDate } from "@/server/analytics/filters";
import {
  addSums, classifyTraffic, creativeBucket, emptySums, normalizeCampaignKey, normalizeState, toMetricRow, utmPlatform,
  type Attr, type CreativeBucket, type MetricRow, type Plat, type Sums, type TrafficKind,
} from "./metrics";

const num = (v: unknown): number => (v == null ? 0 : Number(v));
export const ROW_CAP = 500;

type SumAgg = { spend?: unknown; impressions?: unknown; clicks?: unknown; purchases?: unknown; purchaseValue?: unknown; addToCart?: unknown; initiateCheckout?: unknown } | null;
const SUM_FIELDS = { spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true, addToCart: true, initiateCheckout: true } as const;
export function sumsOf(s: SumAgg): Sums {
  return { spend: num(s?.spend), impressions: num(s?.impressions), clicks: num(s?.clicks), purchases: num(s?.purchases), purchaseValue: num(s?.purchaseValue), addToCart: num(s?.addToCart), initiateCheckout: num(s?.initiateCheckout) };
}

export interface Range { from: string; to: string }
const dateWhere = (r: Range) => ({ gte: dayToDate(r.from), lte: dayToDate(r.to) });
const NO_ATTR: Attr = { orders: 0, newCustomers: 0, revenue: 0 };

export async function storeIdsFor(orgId: string): Promise<string[]> {
  return (await db.store.findMany({ where: { orgId }, select: { id: true } })).map((s) => s.id);
}

/** Orders in range with UTM hints, grouped; excluded orders are left out like on /overview. */
export async function fetchUtmOrders(orgId: string, r: Range) {
  const storeIds = await storeIdsFor(orgId);
  if (!storeIds.length) return [];
  const where: Prisma.OrderWhereInput = { storeId: { in: storeIds }, orderDateIst: dateWhere(r), isExcluded: false };
  return db.order.groupBy({
    by: ["orderDateIst", "landingUtmSource", "landingUtmMedium", "landingUtmCampaign", "isNewCustomer"],
    where, _count: { _all: true }, _sum: { netSales: true },
  });
}
export type UtmOrderGroup = Awaited<ReturnType<typeof fetchUtmOrders>>[number];

const addAttr = (m: Map<string, Attr>, k: string, g: UtmOrderGroup) => {
  const a = m.get(k) ?? { orders: 0, newCustomers: 0, revenue: 0 };
  a.orders += g._count._all; a.revenue += num(g._sum.netSales);
  if (g.isNewCustomer) a.newCustomers += g._count._all;
  m.set(k, a);
};

export function totalRow(rows: MetricRow[], name: string): MetricRow {
  let s = emptySums();
  let a: Attr | null = null;
  for (const r of rows) {
    s = addSums(s, r);
    if (r.attrOrders != null) {
      a = a ?? { orders: 0, newCustomers: 0, revenue: 0 };
      a.orders += r.attrOrders; a.newCustomers += r.attrNew ?? 0; a.revenue += r.attrRevenue ?? 0;
    }
  }
  return toMetricRow({ key: "total", name }, s, a);
}

/** Day-level rows for one platform (reports "by day"). Spend is level=CAMPAIGN so it matches /overview. */
export async function loadDayRows(orgId: string, platform: Plat, r: Range) {
  const [ins, orders] = await Promise.all([
    db.insightDaily.groupBy({ by: ["date"], where: { orgId, platform, level: "CAMPAIGN", date: dateWhere(r) }, _sum: SUM_FIELDS }),
    fetchUtmOrders(orgId, r),
  ]);
  const attr = new Map<string, Attr>();
  for (const g of orders) if (utmPlatform(g.landingUtmSource) === platform) addAttr(attr, dateToDay(g.orderDateIst), g);
  const sums = new Map(ins.map((g) => [dateToDay(g.date), sumsOf(g._sum)]));
  const days = new Set([...sums.keys(), ...attr.keys()]);
  const rows = [...days].sort().map((d) => toMetricRow({ key: d, name: d }, sums.get(d) ?? emptySums(), attr.get(d) ?? NO_ATTR));
  return { rows, total: totalRow(rows, "Total") };
}

type Level = "CAMPAIGN" | "ADSET" | "AD";
interface EntityMeta { name: string; parent?: string | null; status?: string | null; tag?: string | null; campaignKey?: string; stage?: string }

async function entityMeta(orgId: string, platform: Plat | null, level: Level): Promise<Map<string, EntityMeta>> {
  const m = new Map<string, EntityMeta>();
  const plat = platform ? { platform } : {};
  if (level === "CAMPAIGN") {
    const cs = await db.campaign.findMany({ where: { adAccount: { orgId }, ...plat }, select: { adAccountId: true, externalId: true, name: true, status: true, objective: true, channelType: true, funnelStage: true } });
    for (const c of cs) m.set(`${c.adAccountId}:${c.externalId}`, { stage: c.funnelStage, name: c.name, status: c.status, tag: c.channelType ?? c.objective ?? null, campaignKey: normalizeCampaignKey(c.name) });
  } else if (level === "ADSET") {
    const rows = await db.adSet.findMany({ where: { campaign: { adAccount: { orgId }, ...plat } }, select: { externalId: true, name: true, status: true, campaign: { select: { adAccountId: true, name: true } } } });
    for (const a of rows) m.set(`${a.campaign.adAccountId}:${a.externalId}`, { name: a.name, status: a.status, parent: a.campaign.name });
  } else {
    const rows = await db.ad.findMany({ where: { adSet: { campaign: { adAccount: { orgId }, ...plat } } }, select: { externalId: true, name: true, status: true, adSet: { select: { name: true, campaign: { select: { adAccountId: true, name: true } } } } } });
    for (const a of rows) m.set(`${a.adSet.campaign.adAccountId}:${a.externalId}`, { name: a.name, status: a.status, parent: `${a.adSet.campaign.name} / ${a.adSet.name}` });
  }
  return m;
}

/** One row per campaign / ad set / ad. Totals cover ALL entities; rows are capped to the top ROW_CAP by spend. */
export async function loadEntityRows(orgId: string, platform: Plat | null, level: Level, r: Range, withAttribution = false) {
  const plat = platform ? { platform } : {};
  const attribute = withAttribution && level === "CAMPAIGN";
  const [groups, meta, orders] = await Promise.all([
    db.insightDaily.groupBy({ by: ["adAccountId", "entityExtId"], where: { orgId, level, ...plat, date: dateWhere(r) }, _sum: SUM_FIELDS }),
    entityMeta(orgId, platform, level),
    attribute ? fetchUtmOrders(orgId, r) : Promise.resolve([] as UtmOrderGroup[]),
  ]);
  const byName = new Map<string, Attr>();
  if (attribute) for (const g of orders) if (!platform || utmPlatform(g.landingUtmSource) === platform) addAttr(byName, normalizeCampaignKey(g.landingUtmCampaign), g);
  const keyOf = (g: (typeof groups)[number]) => meta.get(`${g.adAccountId}:${g.entityExtId}`)?.campaignKey ?? normalizeCampaignKey(g.entityExtId);
  // Each UTM campaign name is credited to ONE row (the highest spend) so duplicates never double count.
  const owner = new Map<string, string>();
  if (attribute) {
    const best = new Map<string, number>();
    for (const g of groups) {
      const sp = sumsOf(g._sum).spend, k = keyOf(g);
      if (!owner.has(k) || sp > (best.get(k) ?? -1)) { owner.set(k, `${g.adAccountId}:${g.entityExtId}`); best.set(k, sp); }
    }
  }
  const all = groups.map((g) => {
    const k = `${g.adAccountId}:${g.entityExtId}`;
    const m = meta.get(k);
    const ak = keyOf(g);
    const attr = attribute ? (owner.get(ak) === k ? (byName.get(ak) ?? NO_ATTR) : NO_ATTR) : null;
    return toMetricRow({ key: k, name: m?.name ?? `Unnamed (${g.entityExtId})`, parent: m?.parent ?? null, status: m?.status ?? null, tag: m?.tag ?? null }, sumsOf(g._sum), attr);
  }).sort((a, b) => b.spend - a.spend);
  let total = totalRow(all, "Total");
  if (attribute) {
    // Total attribution covers every UTM order group (including ones matching no campaign), like the platform view.
    const ta: Attr = { orders: 0, newCustomers: 0, revenue: 0 };
    for (const a of byName.values()) { ta.orders += a.orders; ta.newCustomers += a.newCustomers; ta.revenue += a.revenue; }
    let sums = emptySums();
    for (const r of all) sums = addSums(sums, r);
    total = toMetricRow({ key: "total", name: "Total" }, sums, ta);
  }
  const byStage: Record<string, { spend: number; campaigns: number }> = { TOP: { spend: 0, campaigns: 0 }, MID: { spend: 0, campaigns: 0 }, BOTTOM: { spend: 0, campaigns: 0 }, UNSET: { spend: 0, campaigns: 0 } };
  if (level === "CAMPAIGN") for (const g of groups) {
    const st = meta.get(`${g.adAccountId}:${g.entityExtId}`)?.stage ?? "UNSET";
    const b = byStage[st] ?? byStage.UNSET;
    b.spend += sumsOf(g._sum).spend; b.campaigns += 1;
  }
  return { rows: all.slice(0, ROW_CAP), total, count: all.length, capped: all.length > ROW_CAP, byStage };
}

/** Rows grouped by Google channel type (Search, Shopping, Performance Max...). */
export async function loadChannelRows(orgId: string, r: Range) {
  const [groups, camps] = await Promise.all([
    db.insightDaily.groupBy({ by: ["adAccountId", "entityExtId"], where: { orgId, platform: "GOOGLE", level: "CAMPAIGN", date: dateWhere(r) }, _sum: SUM_FIELDS }),
    db.campaign.findMany({ where: { adAccount: { orgId }, platform: "GOOGLE" }, select: { adAccountId: true, externalId: true, channelType: true } }),
  ]);
  const ch = new Map(camps.map((c) => [`${c.adAccountId}:${c.externalId}`, c.channelType ?? "UNKNOWN"]));
  const m = new Map<string, { s: Sums; n: number }>();
  for (const g of groups) {
    const k = ch.get(`${g.adAccountId}:${g.entityExtId}`) ?? "UNKNOWN";
    const a = m.get(k) ?? { s: emptySums(), n: 0 };
    a.s = addSums(a.s, sumsOf(g._sum)); a.n += 1; m.set(k, a);
  }
  const label = (k: string) => (k === "UNKNOWN" ? "Not set" : k.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()));
  const rows = [...m.entries()].map(([k, a]) => ({ ...toMetricRow({ key: k, name: label(k) }, a.s), campaigns: a.n })).sort((a, b) => b.spend - a.spend);
  return { rows, total: totalRow(rows, "Total") };
}

/** Platform and spend-bucket (Performance / Branding / Retention) breakdown from campaign rows. */
export async function loadPlatformRows(orgId: string, r: Range) {
  const [groups, camps, orders] = await Promise.all([
    db.insightDaily.groupBy({ by: ["platform", "adAccountId", "entityExtId"], where: { orgId, level: "CAMPAIGN", date: dateWhere(r) }, _sum: SUM_FIELDS }),
    db.campaign.findMany({ where: { adAccount: { orgId } }, select: { adAccountId: true, externalId: true, spendCategory: true } }),
    fetchUtmOrders(orgId, r),
  ]);
  const cat = new Map(camps.map((c) => [`${c.adAccountId}:${c.externalId}`, c.spendCategory as string]));
  const byPlat = new Map<string, Sums>();
  const byCat = new Map<string, Sums>();
  for (const g of groups) {
    const s = sumsOf(g._sum);
    byPlat.set(g.platform, addSums(byPlat.get(g.platform) ?? emptySums(), s));
    const c = cat.get(`${g.adAccountId}:${g.entityExtId}`) ?? "UNCATEGORIZED";
    byCat.set(c, addSums(byCat.get(c) ?? emptySums(), s));
  }
  const attr = new Map<string, Attr>();
  for (const g of orders) { const p = utmPlatform(g.landingUtmSource); if (p) addAttr(attr, p, g); }
  const label: Record<string, string> = { META: "Meta Ads", GOOGLE: "Google Ads" };
  const platforms = (["META", "GOOGLE"] as const).map((p) => toMetricRow({ key: p, name: label[p] }, byPlat.get(p) ?? emptySums(), attr.get(p) ?? NO_ATTR));
  const catLabel: Record<string, string> = { PERFORMANCE: "Performance", BRANDING: "Branding", RETENTION: "Retention", UNCATEGORIZED: "Not categorised" };
  const categories = [...byCat.entries()].map(([k, s]) => toMetricRow({ key: k, name: catLabel[k] ?? k }, s)).sort((a, b) => b.spend - a.spend);
  return { platforms, total: totalRow(platforms, "Total"), categories };
}

export interface BucketRow extends MetricRow { creativeCount: number; adCount: number }
export interface CreativeRow extends MetricRow { creativeKind: string; adCount: number; bucket: CreativeBucket }

export async function loadCreativeAnalysis(orgId: string, platform: Plat, r: Range) {
  const [groups, ads, camp] = await Promise.all([
    db.insightDaily.groupBy({ by: ["adAccountId", "entityExtId"], where: { orgId, level: "AD", platform, date: dateWhere(r) }, _sum: SUM_FIELDS }),
    db.ad.findMany({ where: { adSet: { campaign: { adAccount: { orgId }, platform } } }, select: { externalId: true, creative: { select: { id: true, name: true, kind: true } }, adSet: { select: { campaign: { select: { adAccountId: true } } } } } }),
    db.insightDaily.aggregate({ where: { orgId, platform, level: "CAMPAIGN", date: dateWhere(r) }, _sum: { spend: true } }),
  ]);
  const adMap = new Map(ads.map((a) => [`${a.adSet.campaign.adAccountId}:${a.externalId}`, a.creative]));
  const bucketSums = new Map<CreativeBucket, { s: Sums; creatives: Set<string>; ads: number }>();
  const creatives = new Map<string, { name: string; kind: string; bucket: CreativeBucket; s: Sums; ads: number }>();
  let total = emptySums();
  for (const g of groups) {
    const s = sumsOf(g._sum);
    total = addSums(total, s);
    const c = adMap.get(`${g.adAccountId}:${g.entityExtId}`);
    const bucket = creativeBucket(c?.kind);
    const ck = c?.id ?? "unknown";
    const b = bucketSums.get(bucket) ?? { s: emptySums(), creatives: new Set<string>(), ads: 0 };
    b.s = addSums(b.s, s); b.ads += 1; b.creatives.add(ck); bucketSums.set(bucket, b);
    const cr = creatives.get(ck) ?? { name: c?.name ?? "Creative not linked", kind: c?.kind ?? "UNKNOWN", bucket, s: emptySums(), ads: 0 };
    cr.s = addSums(cr.s, s); cr.ads += 1; creatives.set(ck, cr);
  }
  const names: CreativeBucket[] = ["Smart Carousel", "Video", "Newsfeed", "Other"];
  const buckets: BucketRow[] = names.map((k) => {
    const b = bucketSums.get(k);
    return { ...toMetricRow({ key: k, name: k }, b?.s ?? emptySums()), creativeCount: b?.creatives.size ?? 0, adCount: b?.ads ?? 0 };
  });
  const rows: CreativeRow[] = [...creatives.entries()].map(([id, c]) => ({
    ...toMetricRow({ key: id, name: c.name, tag: c.bucket }, c.s), creativeKind: c.kind, adCount: c.ads, bucket: c.bucket,
  })).sort((a, b) => b.spend - a.spend);
  return { buckets, creatives: rows.slice(0, ROW_CAP), total: toMetricRow({ key: "total", name: "Total" }, total), hasData: groups.length > 0, campaignSpend: num(camp._sum.spend) };
}

export interface RegionRow { key: string; state: string; orders: number; revenue: number; aov: number | null; share: number | null; newCustomers: number }
export async function loadRegions(orgId: string, r: Range): Promise<RegionRow[]> {
  const storeIds = await storeIdsFor(orgId);
  if (!storeIds.length) return [];
  const g = await db.order.groupBy({ by: ["shipState", "isNewCustomer"], where: { storeId: { in: storeIds }, orderDateIst: dateWhere(r), isExcluded: false }, _count: { _all: true }, _sum: { netSales: true } });
  const m = new Map<string, { orders: number; revenue: number; nw: number }>();
  for (const x of g) {
    const k = normalizeState(x.shipState);
    const a = m.get(k) ?? { orders: 0, revenue: 0, nw: 0 };
    a.orders += x._count._all; a.revenue += num(x._sum.netSales); if (x.isNewCustomer) a.nw += x._count._all;
    m.set(k, a);
  }
  const total = [...m.values()].reduce((s, a) => s + a.revenue, 0);
  return [...m.entries()].map(([state, a]) => ({ key: state, state, orders: a.orders, revenue: a.revenue, aov: a.orders ? a.revenue / a.orders : null, share: total > 0 ? a.revenue / total : null, newCustomers: a.nw })).sort((a, b) => b.revenue - a.revenue);
}

export interface TrafficRow { key: TrafficKind; orders: number; revenue: number; newCustomers: number; aov: number | null; spend: number | null; roas: number | null; share: number | null }
export async function loadOrganicVsPaid(orgId: string, r: Range) {
  const [orders, spend] = await Promise.all([
    fetchUtmOrders(orgId, r),
    db.insightDaily.groupBy({ by: ["platform"], where: { orgId, level: "CAMPAIGN", date: dateWhere(r) }, _sum: { spend: true } }),
  ]);
  const kinds: TrafficKind[] = ["META_PAID", "GOOGLE_PAID", "OTHER_TAGGED", "UNTAGGED"];
  const acc = new Map<TrafficKind, { o: number; rev: number; nw: number }>(kinds.map((k) => [k, { o: 0, rev: 0, nw: 0 }]));
  for (const g of orders) {
    const a = acc.get(classifyTraffic(g.landingUtmSource, g.landingUtmMedium))!;
    a.o += g._count._all; a.rev += num(g._sum.netSales); if (g.isNewCustomer) a.nw += g._count._all;
  }
  const sp = new Map(spend.map((s) => [s.platform as string, num(s._sum.spend)]));
  const totalRev = [...acc.values()].reduce((s, a) => s + a.rev, 0);
  const totalOrders = [...acc.values()].reduce((s, a) => s + a.o, 0);
  const rows: TrafficRow[] = kinds.map((k) => {
    const a = acc.get(k)!;
    const s = k === "META_PAID" ? sp.get("META") ?? 0 : k === "GOOGLE_PAID" ? sp.get("GOOGLE") ?? 0 : null;
    return { key: k, orders: a.o, revenue: a.rev, newCustomers: a.nw, aov: a.o ? a.rev / a.o : null, spend: s, roas: s ? a.rev / s : null, share: totalRev > 0 ? a.rev / totalRev : null };
  });
  const tagged = rows.filter((x) => x.key !== "UNTAGGED").reduce((s, x) => s + x.orders, 0);
  return { rows, totalOrders, totalRev, tagged };
}
