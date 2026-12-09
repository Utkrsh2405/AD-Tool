
import { db } from "@/server/db";
import { funnelRate as rate } from "@/lib/mof-reports/rate";
export interface MofRow {
  id: string; name: string; platform: string; spend: number; linkClicks: number; addToCart: number; checkout: number; purchases: number;
  cartRate: number | null; checkoutRate: number | null; purchaseRate: number | null; costPerCart: number | null;
}

const bounds = (r: { from: string; to: string }) => ({ gte: new Date(`${r.from}T00:00:00.000Z`), lte: new Date(`${r.to}T00:00:00.000Z`) });

/** View content is not stored by the sync, so the funnel starts at link clicks. */
export async function loadMof(orgId: string, range: { from: string; to: string }): Promise<MofRow[]> {
  const g = await db.insightDaily.groupBy({
    by: ["platform", "entityExtId"],
    where: { orgId, level: "CAMPAIGN", date: bounds(range), platform: { in: ["META", "GOOGLE"] } },
    _sum: { spend: true, linkClicks: true, clicks: true, addToCart: true, initiateCheckout: true, purchases: true },
  });
  const camps = await db.campaign.findMany({ where: { adAccount: { orgId }, externalId: { in: g.map((x) => x.entityExtId) } }, select: { externalId: true, name: true } });
  const names = new Map(camps.map((c) => [c.externalId, c.name]));
  return g
    .map((x) => {
      const clicks = Number(x._sum.linkClicks ?? 0) || Number(x._sum.clicks ?? 0);
      const cart = Number(x._sum.addToCart ?? 0), co = Number(x._sum.initiateCheckout ?? 0), pu = Number(x._sum.purchases ?? 0), spend = Number(x._sum.spend ?? 0);
      return {
        id: `${x.platform}:${x.entityExtId}`, name: names.get(x.entityExtId) ?? x.entityExtId, platform: x.platform === "META" ? "Meta" : "Google",
        spend, linkClicks: clicks, addToCart: cart, checkout: co, purchases: pu,
        cartRate: rate(cart, clicks), checkoutRate: rate(co, cart), purchaseRate: rate(pu, co), costPerCart: cart > 0 ? spend / cart : null,
      };
    })
    .filter((r) => r.addToCart > 0 || r.checkout > 0 || r.purchases > 0)
    .sort((a, b) => b.spend - a.spend);
}

export interface OmniData {
  online: { spend: number; orders: number; revenue: number };
  offline: { orders: number; revenue: number; simulated: boolean; events: number } | null;
}

export async function loadOmni(orgId: string, range: { from: string; to: string }): Promise<OmniData> {
  const o = await db.insightDaily.aggregate({ where: { orgId, level: "CAMPAIGN", date: bounds(range), platform: { in: ["META", "GOOGLE"] } }, _sum: { spend: true, purchases: true, purchaseValue: true } });
  const logs = await db.omniEventLog.findMany({
    where: { orgId, kind: "OFFLINE", createdAt: { gte: new Date(`${range.from}T00:00:00.000Z`), lt: new Date(new Date(`${range.to}T00:00:00.000Z`).getTime() + 86400000) } },
    select: { payloadSummary: true, simulated: true }, take: 5000,
  });
  let orders = 0, revenue = 0;
  for (const l of logs) {
    const p = (l.payloadSummary ?? {}) as Record<string, unknown>;
    orders += Number(p.orders ?? p.count ?? 1) || 0;
    revenue += Number(p.revenue ?? p.value ?? 0) || 0;
  }
  return {
    online: { spend: Number(o._sum.spend ?? 0), orders: Number(o._sum.purchases ?? 0), revenue: Number(o._sum.purchaseValue ?? 0) },
    offline: logs.length ? { orders, revenue, simulated: logs.some((l) => l.simulated), events: logs.length } : null,
  };
}
