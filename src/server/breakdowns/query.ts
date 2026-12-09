import { db } from "@/server/db";
import { decorate, type BreakdownDimension, type BreakdownRow } from "@/lib/breakdowns/analyze";

export async function loadBreakdown(orgId: string, dimension: BreakdownDimension, range: { from: string; to: string }, platform: "META" | "GOOGLE" | undefined, wastedAboveInr: number): Promise<BreakdownRow[]> {
  const g = await db.insightBreakdown.groupBy({
    by: ["platform", "key"],
    where: { orgId, dimension, date: { gte: new Date(`${range.from}T00:00:00.000Z`), lte: new Date(`${range.to}T00:00:00.000Z`) }, ...(platform ? { platform } : {}) },
    _sum: { spend: true, impressions: true, clicks: true, conversions: true, revenue: true },
    _max: { label: true },
  });
  return decorate(
    g.map((r) => ({
      platform: r.platform as "META" | "GOOGLE", key: r.key, label: r._max.label ?? r.key,
      spend: Number(r._sum.spend ?? 0), impressions: Number(r._sum.impressions ?? 0), clicks: Number(r._sum.clicks ?? 0),
      conversions: Number(r._sum.conversions ?? 0), revenue: Number(r._sum.revenue ?? 0),
    })).sort((a, b) => b.spend - a.spend),
    wastedAboveInr,
  );
}
