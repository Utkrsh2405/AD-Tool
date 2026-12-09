import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import type { AdListRow } from "./ads-model";

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
const num = (v: unknown) => Number(v ?? 0);

/** All non-deleted ads of the org with AD-level InsightDaily summed over [from, to]. */
export async function listAdsForRange(orgId: string, range: { from: string; to: string }): Promise<AdListRow[]> {
  const [ads, sums] = await Promise.all([
    db.ad.findMany({
      where: { status: { not: "DELETED" }, adSet: { campaign: { adAccount: { orgId, platform: { in: ["META", "GOOGLE"] } } } } },
      include: { creative: true, adSet: { include: { campaign: { include: { adAccount: { include: { connection: { select: { config: true } } } } } } } } },
      orderBy: { name: "asc" },
      take: 3000,
    }),
    db.insightDaily.groupBy({
      by: ["entityExtId", "platform"],
      where: { orgId, level: "AD", date: { gte: day(range.from), lte: day(range.to) } },
      _sum: { spend: true, impressions: true, clicks: true, purchaseValue: true },
    }),
  ]);
  const m = new Map(sums.map((s) => [`${s.platform}:${s.entityExtId}`, s._sum]));
  return ads.map((a) => {
    const c = a.adSet.campaign;
    const s = m.get(`${c.platform}:${a.externalId}`);
    return {
      id: a.id, externalId: a.externalId, platform: c.platform as "META" | "GOOGLE", name: a.name, status: a.status,
      kind: a.creative?.kind ?? null, thumbnailUrl: a.creative?.thumbnailUrl ?? null, primaryText: a.creative?.primaryText ?? null,
      headline: a.creative?.headline ?? null, cta: a.creative?.cta ?? null, landingUrl: a.creative?.landingUrl ?? null,
      campaignName: c.name, firstSeenAt: a.creative?.firstSeenAt.toISOString() ?? null,
      spend: num(s?.spend), impressions: num(s?.impressions), clicks: num(s?.clicks), purchaseValue: num(s?.purchaseValue),
      canWrite: isDemoConnection(c.adAccount.connection),
    };
  });
}
