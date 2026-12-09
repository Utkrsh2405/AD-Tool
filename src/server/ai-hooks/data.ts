import { db } from "@/server/db";
import { BUILTIN_DIMENSIONS, isImageDerivable, type DimensionDef } from "@/lib/ai-hooks/dimensions";
import { rankDimension, type AdPerf, type DimensionTable } from "@/lib/ai-hooks/aggregate";
import { dayToDate } from "@/server/analytics/filters";

export type PlatformFilter = "ALL" | "META" | "GOOGLE";

export async function listCustomDimensions(orgId: string): Promise<DimensionDef[]> {
  const rows = await db.aiHookDimension.findMany({ where: { orgId, isCustom: true, isEnabled: true }, orderBy: { label: "asc" } });
  return rows.map((r) => ({ key: r.key, label: r.label, help: r.description ?? "Your own dimension.", source: "IMAGE_COPY" as const, vocab: [], isCustom: true }));
}

export async function allDimensions(orgId: string): Promise<DimensionDef[]> {
  return [...BUILTIN_DIMENSIONS, ...(await listCustomDimensions(orgId))];
}

/** Ad-level spend and revenue for the date range, one row per ad that has a creative and spent money. */
export async function loadAdPerf(orgId: string, range: { from: string; to: string }, platform: PlatformFilter): Promise<AdPerf[]> {
  const platformWhere = platform === "ALL" ? {} : { platform };
  const [ads, sums] = await Promise.all([
    db.ad.findMany({
      where: { creativeId: { not: null }, adSet: { campaign: { adAccount: { orgId }, ...platformWhere } } },
      select: { id: true, externalId: true, creativeId: true, adSet: { select: { campaign: { select: { platform: true } } } } },
    }),
    db.insightDaily.groupBy({
      by: ["platform", "entityExtId"],
      where: { orgId, level: "AD", date: { gte: dayToDate(range.from), lte: dayToDate(range.to) }, ...platformWhere },
      _sum: { spend: true, purchaseValue: true },
    }),
  ]);
  const perf = new Map(sums.map((s) => [`${s.platform}|${s.entityExtId}`, { spend: Number(s._sum.spend ?? 0), revenue: Number(s._sum.purchaseValue ?? 0) }]));
  const out: AdPerf[] = [];
  for (const a of ads) {
    const p = perf.get(`${a.adSet.campaign.platform}|${a.externalId}`);
    if (!p || p.spend <= 0 || !a.creativeId) continue;
    out.push({ adId: a.id, creativeId: a.creativeId, platform: a.adSet.campaign.platform as "META" | "GOOGLE", spend: p.spend, revenue: p.revenue });
  }
  return out;
}

export interface RealView {
  tables: DimensionTable[];
  adsWithSpend: number;
  adsTagged: number;
  creativesTagged: number;
}

export async function loadRealView(orgId: string, range: { from: string; to: string }, platform: PlatformFilter, dims: DimensionDef[]): Promise<RealView> {
  const imageDims = dims.filter(isImageDerivable);
  const [ads, tags] = await Promise.all([
    loadAdPerf(orgId, range, platform),
    db.aiHookTag.findMany({ where: { orgId, dimension: { in: imageDims.map((d) => d.key) } }, select: { creativeId: true, dimension: true, value: true } }),
  ]);
  const byDim = new Map<string, Map<string, string>>();
  for (const t of tags) {
    const m = byDim.get(t.dimension) ?? new Map<string, string>();
    m.set(t.creativeId, t.value);
    byDim.set(t.dimension, m);
  }
  const tables = imageDims.map((d) => rankDimension(d.key, d.label, ads, byDim.get(d.key) ?? new Map()));
  const taggedCreatives = new Set(tags.map((t) => t.creativeId));
  return { tables, adsWithSpend: ads.length, adsTagged: ads.filter((a) => taggedCreatives.has(a.creativeId)).length, creativesTagged: taggedCreatives.size };
}
