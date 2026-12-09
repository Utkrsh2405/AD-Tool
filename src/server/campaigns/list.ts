import { db } from "@/server/db";

export interface CampaignRow {
  id: string;
  externalId: string;
  platform: "META" | "GOOGLE";
  name: string;
  status: string;
  bucket: string;
  budget: number | null;
  budgetType: string | null;
  budgetLevel: string | null;
  targetRoas: number | null;
  spend7d: number;
  purchases7d: number;
  roas7d: number | null;
  cpa7d: number | null;
  /** Daily spend for the last 7 days, oldest first (for sparklines). */
  trend?: number[];
}

const daysAgo = (n: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
};

export async function listCampaignRows(orgId: string): Promise<{ rows: CampaignRow[]; lastSync: Date | null }> {
  const [campaigns, sums, sync, daily] = await Promise.all([
    db.campaign.findMany({
      where: { adAccount: { orgId, platform: { in: ["META", "GOOGLE"] } }, status: { notIn: ["DELETED", "ARCHIVED"] } },
      orderBy: { name: "asc" },
      take: 1000,
    }),
    db.insightDaily.groupBy({
      by: ["entityExtId", "platform"],
      where: { orgId, level: "CAMPAIGN", date: { gte: daysAgo(7) } },
      _sum: { spend: true, purchases: true, purchaseValue: true },
    }),
    db.syncRun.findFirst({ where: { orgId, status: "SUCCESS" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
    db.insightDaily.findMany({
      where: { orgId, level: "CAMPAIGN", date: { gte: daysAgo(6) } },
      select: { entityExtId: true, platform: true, date: true, spend: true },
    }),
  ]);
  const trendByKey = new Map<string, number[]>();
  for (const d of daily) {
    const k = `${d.platform}:${d.entityExtId}`;
    const arr = trendByKey.get(k) ?? new Array<number>(7).fill(0);
    const idx = 6 - Math.round((daysAgo(0).getTime() - d.date.getTime()) / 86400000);
    if (idx >= 0 && idx < 7) arr[idx] = (arr[idx] ?? 0) + Number(d.spend ?? 0);
    trendByKey.set(k, arr);
  }
  const byKey = new Map(sums.map((s) => [`${s.platform}:${s.entityExtId}`, s._sum]));
  const rows = campaigns.map((c): CampaignRow => {
    const s = byKey.get(`${c.platform}:${c.externalId}`);
    const spend = Number(s?.spend ?? 0);
    const purchases = Number(s?.purchases ?? 0);
    const value = Number(s?.purchaseValue ?? 0);
    return {
      id: c.id,
      externalId: c.externalId,
      platform: c.platform as "META" | "GOOGLE",
      name: c.name,
      status: c.status,
      bucket: c.spendCategory,
      budget: c.budget ? Number(c.budget) : null,
      budgetType: c.budgetType,
      budgetLevel: c.budgetLevel,
      targetRoas: c.targetRoas ? Number(c.targetRoas) : null,
      spend7d: spend,
      purchases7d: purchases,
      roas7d: spend > 0 ? value / spend : null,
      cpa7d: purchases > 0 ? spend / purchases : null,
      trend: trendByKey.get(`${c.platform}:${c.externalId}`),
    };
  });
  return { rows, lastSync: sync?.finishedAt ?? null };
}
