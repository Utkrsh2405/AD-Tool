import { db } from "@/server/db";
import { dayToDate } from "@/server/analytics/filters";
import { orgHasDemoData } from "@/server/demo/guard";
import { computeMixShares, type MixShare } from "@/lib/omni/media-mix";
import { generateEmqTips, type EmqTip } from "@/lib/omni/emq";

const LABEL: Record<string, string> = { META: "Meta Ads", GOOGLE: "Google Ads" };

export async function getMediaMix(orgId: string, from: string, to: string): Promise<{ rows: MixShare[]; isDemo: boolean }> {
  const [g, isDemo] = await Promise.all([
    db.insightDaily.groupBy({
      by: ["platform"],
      where: { orgId, level: "CAMPAIGN", date: { gte: dayToDate(from), lte: dayToDate(to) } },
      _sum: { spend: true, purchaseValue: true, purchases: true },
    }),
    orgHasDemoData(orgId),
  ]);
  const rows = computeMixShares(g.map((x) => ({ key: x.platform, label: LABEL[x.platform] ?? x.platform, spend: Number(x._sum.spend ?? 0), revenue: Number(x._sum.purchaseValue ?? 0), purchases: Number(x._sum.purchases ?? 0) })));
  return { rows, isDemo };
}

export interface CapiState {
  isDemo: boolean;
  pixelId: string | null;
  pixelFromAdAccount: boolean;
  hasToken: boolean;
  testEventCode: string | null;
  metaConnected: boolean;
  orders: number;
  tips: EmqTip[];
  log: { id: string; createdAt: Date; simulated: boolean; summary: string }[];
}

export async function getCapiState(orgId: string, from: string, to: string): Promise<CapiState> {
  const [cfgRow, isDemo, acct, metaConn, log] = await Promise.all([
    db.orgSettings.findUnique({ where: { orgId } }),
    orgHasDemoData(orgId),
    db.adAccount.findFirst({ where: { orgId, platform: "META", pixelId: { not: null } }, select: { pixelId: true } }),
    db.connection.findFirst({ where: { orgId, platform: "META", status: "ACTIVE" }, select: { id: true } }),
    db.omniEventLog.findMany({ where: { orgId, kind: "CAPI_EVENT" }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const raw = cfgRow?.config && typeof cfgRow.config === "object" && !Array.isArray(cfgRow.config) ? (cfgRow.config as Record<string, unknown>) : {};
  const c = (raw.omniCapi ?? {}) as { pixelId?: string; tokenEnc?: string; testEventCode?: string };
  const base = { store: { orgId }, isTest: false, cancelledAt: null, orderDateIst: { gte: dayToDate(from), lte: dayToDate(to) } };
  const [orders, withEmail, withPhone, withExt] = await Promise.all([
    db.order.count({ where: base }),
    db.order.count({ where: { ...base, customer: { emailHash: { not: null } } } }),
    db.order.count({ where: { ...base, customer: { phoneHash: { not: null } } } }),
    db.order.count({ where: { ...base, customerId: { not: null } } }),
  ]);
  const pixelId = c.pixelId || acct?.pixelId || null;
  return {
    isDemo,
    pixelId,
    pixelFromAdAccount: !c.pixelId && !!acct?.pixelId,
    hasToken: !!c.tokenEnc,
    testEventCode: c.testEventCode ?? null,
    metaConnected: !!metaConn,
    orders,
    tips: generateEmqTips({ orders, withEmail, withPhone, withExternalId: withExt, pixelKnown: !!pixelId }),
    log: log.map((l) => {
      const s = (l.payloadSummary ?? {}) as { event?: string; note?: string };
      return { id: l.id, createdAt: l.createdAt, simulated: l.simulated, summary: `${s.event ?? "Event"}${s.note ? ` - ${s.note}` : ""}` };
    }),
  };
}

/** Offline (point-of-sale) orders only. Empty when the store has none. */
export async function getStoreReport(orgId: string, from: string, to: string) {
  const g = await db.order.groupBy({
    by: ["shipCity"],
    where: { store: { orgId }, isTest: false, cancelledAt: null, salesChannel: { in: ["pos", "POS", "point_of_sale"] }, orderDateIst: { gte: dayToDate(from), lte: dayToDate(to) } },
    _sum: { netSales: true },
    _count: { _all: true },
  });
  return g.map((x) => ({ location: x.shipCity ?? "Store (location not recorded)", orders: x._count._all, netSales: Number(x._sum.netSales ?? 0) })).sort((a, b) => b.netSales - a.netSales);
}

export async function getOverviewNumbers(orgId: string, from: string, to: string) {
  const [mix, capi, store] = await Promise.all([getMediaMix(orgId, from, to), getCapiState(orgId, from, to), getStoreReport(orgId, from, to)]);
  return { mix, capi, store };
}
