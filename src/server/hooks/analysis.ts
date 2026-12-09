import { db } from "@/server/db";
import { dayToDate } from "@/server/analytics/filters";

export interface HookRow {
  key: string; slot: number; slotName: string; value: string; ads: number;
  spend: number; impressions: number; clicks: number; ctr: number | null; cpc: number | null;
}
export interface HookAnalysis {
  rows: HookRow[];
  /** "link" when inline link clicks exist in the data, else "all" (falls back to all clicks). */
  clickBasis: "link" | "all";
  adsWithData: number; totalAds: number; slotCount: number;
  /** All ad-level spend in the range (any ad, hooked or not), for reconciliation. */
  totalSpend: number;
}

export async function hookAnalysis(orgId: string, from: string, to: string, opts: { slot?: number; groupBy?: "slot" | "value" } = {}): Promise<HookAnalysis> {
  const [slots, hooks, totalAds, spendAgg] = await Promise.all([
    db.hookSlot.findMany({ where: { orgId }, select: { slot: true, name: true } }),
    db.adHook.findMany({ where: { orgId, ...(opts.slot ? { slot: opts.slot } : {}) }, select: { adId: true, slot: true, value: true } }),
    db.ad.count({ where: { adSet: { campaign: { adAccount: { orgId } } } } }),
    db.insightDaily.aggregate({ where: { orgId, level: "AD", date: { gte: dayToDate(from), lte: dayToDate(to) } }, _sum: { spend: true } }),
  ]);
  const totalSpend = Math.round(Number(spendAgg._sum.spend ?? 0) * 100) / 100;
  if (!hooks.length) return { rows: [], clickBasis: "link", adsWithData: 0, totalAds, slotCount: slots.length, totalSpend };
  const adIds = [...new Set(hooks.map((h) => h.adId))];
  const ads: { id: string; externalId: string; adSet: { campaign: { adAccountId: string } } }[] = [];
  for (let i = 0; i < adIds.length; i += 5000) {
    ads.push(...(await db.ad.findMany({ where: { id: { in: adIds.slice(i, i + 5000) } }, select: { id: true, externalId: true, adSet: { select: { campaign: { select: { adAccountId: true } } } } } })));
  }
  const idByExt = new Map(ads.map((a) => [`${a.adSet.campaign.adAccountId}|${a.externalId}`, a.id]));
  const ins = await db.insightDaily.groupBy({
    by: ["adAccountId", "entityExtId"],
    where: { orgId, level: "AD", date: { gte: dayToDate(from), lte: dayToDate(to) } },
    _sum: { spend: true, impressions: true, clicks: true, linkClicks: true },
  });
  const perAd = new Map<string, { spend: number; imp: number; clicks: number; link: number }>();
  for (const r of ins) {
    const id = idByExt.get(`${r.adAccountId}|${r.entityExtId}`);
    if (!id) continue;
    perAd.set(id, { spend: Number(r._sum.spend ?? 0), imp: Number(r._sum.impressions ?? 0), clicks: Number(r._sum.clicks ?? 0), link: Number(r._sum.linkClicks ?? 0) });
  }
  let link = 0, all = 0;
  for (const v of perAd.values()) { link += v.link; all += v.clicks; }
  const clickBasis: "link" | "all" = link > 0 || all === 0 ? "link" : "all";
  const names = new Map(slots.map((s) => [s.slot, s.name]));
  const byValue = opts.groupBy === "value";
  const groups = new Map<string, HookRow>();
  for (const h of hooks) {
    const m = perAd.get(h.adId);
    if (!m) continue;
    const key = byValue ? h.value.toLowerCase() : `${h.slot}|${h.value.toLowerCase()}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, slot: byValue ? 0 : h.slot, slotName: byValue ? "All hooks" : (names.get(h.slot) ?? `Hook ${h.slot}`), value: h.value, ads: 0, spend: 0, impressions: 0, clicks: 0, ctr: null, cpc: null };
      groups.set(key, g);
    }
    g.ads += 1; g.spend += m.spend; g.impressions += m.imp; g.clicks += clickBasis === "link" ? m.link : m.clicks;
  }
  const rows = [...groups.values()].map((g) => ({
    ...g, spend: Math.round(g.spend * 100) / 100,
    ctr: g.impressions > 0 ? g.clicks / g.impressions : null,
    cpc: g.clicks > 0 ? g.spend / g.clicks : null,
  }));
  return { rows, clickBasis, adsWithData: perAd.size, totalAds, slotCount: slots.length, totalSpend };
}

export const SORTS = ["spend", "impressions", "ctr", "cpc"] as const;
export type SortKey = (typeof SORTS)[number];
export function sortRows(rows: HookRow[], by: SortKey): HookRow[] {
  const dir = by === "cpc" ? 1 : -1; // lower CPC is better
  return [...rows].sort((a, b) => {
    const x = a[by], y = b[by];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x - y) * dir;
  });
}
