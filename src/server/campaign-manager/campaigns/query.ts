import { db } from "@/server/db";
import { EMPTY_SUMS, addSums, selectPage, tabCounts, toMetrics, type ListQuery, type Metrics, type Sums } from "./metrics";

export interface ListRow {
  id: string; externalId: string; platform: "META" | "GOOGLE"; name: string; status: string; bucket: string;
  objective: string | null; startTime: Date | null; owners: string[];
  budget: number | null; budgetType: string | null; budgetLevel: string | null; targetRoas: number | null; m: Metrics;
}
export interface AdsetListRow { externalId: string; name: string; status: string; budget: number | null; m: Metrics }

export interface CampaignListResult {
  rows: ListRow[]; total: number; page: number; totals: Metrics; counts: { all: number; active: number; paused: number };
  options: { objectives: string[]; owners: string[] }; lastSync: Date | null; hasAny: boolean;
}

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const num = (v: unknown) => Number(v ?? 0);

/** Aggregates InsightDaily over [from, to] per entity at the given level. */
async function sumsByEntity(orgId: string, level: "CAMPAIGN" | "ADSET", from: string, to: string, ids?: string[]) {
  const grouped = await db.insightDaily.groupBy({
    by: ["entityExtId", "platform"],
    where: { orgId, level, date: { gte: day(from), lte: day(to) }, ...(ids ? { entityExtId: { in: ids } } : {}) },
    _sum: { spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true, addToCart: true },
  });
  // Frequency is an average per day, so it needs impression weighting: fetch only rows that carry it.
  const freq = await db.insightDaily.findMany({
    where: { orgId, level, date: { gte: day(from), lte: day(to) }, frequency: { not: null }, ...(ids ? { entityExtId: { in: ids } } : {}) },
    select: { entityExtId: true, platform: true, frequency: true, impressions: true },
  });
  const m = new Map<string, Sums>();
  for (const g of grouped) {
    m.set(`${g.platform}:${g.entityExtId}`, {
      spend: num(g._sum.spend), impressions: num(g._sum.impressions), clicks: num(g._sum.clicks),
      purchases: num(g._sum.purchases), purchaseValue: num(g._sum.purchaseValue), addToCart: num(g._sum.addToCart), freqWeighted: 0, freqImpressions: 0,
    });
  }
  for (const f of freq) {
    const s = m.get(`${f.platform}:${f.entityExtId}`);
    if (s) { s.freqWeighted += num(f.frequency) * num(f.impressions); s.freqImpressions += num(f.impressions); }
  }
  return m;
}

export async function listCampaignsForRange(orgId: string, q: ListQuery, range: { from: string; to: string }, now = new Date()): Promise<CampaignListResult> {
  const [campaigns, sums, sync] = await Promise.all([
    db.campaign.findMany({
      where: { adAccount: { orgId, platform: { in: ["META", "GOOGLE"] } }, status: { notIn: ["DELETED", "ARCHIVED"] } },
      include: { tagLinks: { include: { tag: { select: { name: true, kind: true } } } } },
      orderBy: { name: "asc" }, take: 2000,
    }),
    sumsByEntity(orgId, "CAMPAIGN", range.from, range.to),
    db.syncRun.findFirst({ where: { orgId, status: "SUCCESS" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  const all: ListRow[] = campaigns.map((c) => ({
    id: c.id, externalId: c.externalId, platform: c.platform as "META" | "GOOGLE", name: c.name, status: c.status, bucket: c.spendCategory,
    objective: c.objective ?? c.channelType ?? null, startTime: c.startTime,
    owners: c.tagLinks.filter((l) => l.tag.kind === "OWNERSHIP").map((l) => l.tag.name),
    budget: c.budget ? Number(c.budget) : null, budgetType: c.budgetType, budgetLevel: c.budgetLevel, targetRoas: c.targetRoas ? Number(c.targetRoas) : null,
    m: toMetrics(sums.get(`${c.platform}:${c.externalId}`) ?? EMPTY_SUMS),
  }));
  const sel = selectPage(all, q, now);
  // Totals follow the filters (all pages), summed from raw sums so ratios stay correct.
  let t = EMPTY_SUMS;
  for (const c of sel.filtered) t = addSums(t, sums.get(`${c.platform}:${c.externalId}`) ?? EMPTY_SUMS);
  return {
    rows: sel.rows, total: sel.total, page: sel.page, totals: toMetrics(t), counts: tabCounts(all, q, now),
    options: {
      objectives: [...new Set(all.map((c) => c.objective).filter((x): x is string => !!x))].sort(),
      owners: [...new Set(all.flatMap((c) => c.owners))].sort(),
    },
    lastSync: sync?.finishedAt ?? null, hasAny: all.length > 0,
  };
}

export async function listAdsetsForCampaign(orgId: string, platform: "META" | "GOOGLE", campaignExtId: string, range: { from: string; to: string }): Promise<AdsetListRow[]> {
  const sets = await db.adSet.findMany({
    where: { campaign: { externalId: campaignExtId, platform, adAccount: { orgId } }, status: { notIn: ["DELETED", "ARCHIVED"] } },
    orderBy: { name: "asc" }, take: 200,
  });
  if (!sets.length) return [];
  const sums = await sumsByEntity(orgId, "ADSET", range.from, range.to, sets.map((s) => s.externalId));
  return sets.map((s) => ({
    externalId: s.externalId, name: s.name, status: s.status, budget: s.budget ? Number(s.budget) : null,
    m: toMetrics(sums.get(`${platform}:${s.externalId}`) ?? EMPTY_SUMS),
  }));
}
