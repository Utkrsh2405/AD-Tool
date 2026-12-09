import type { SpendCategory } from "@prisma/client";
import { db } from "@/server/db";
import type { Channel, DashboardFilters, MetricValues, OverviewData, SeriesPoint } from "@/lib/metrics/types";
import { addBase, deriveAll, emptyBase, sumBases, type Base } from "./derive";
import { dayToDate, eachDay, resolveCompareRange } from "./filters";
import { getPacing } from "./pacing";
import { adBase, fetchAdRows, fetchOrderDaily, orderWhere, type AdRow } from "./queries";

const CATEGORIES: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"];
const CHANNELS: Channel[] = ["META", "GOOGLE"];
const n = (v: unknown): number => (v == null ? 0 : Number(v));
const r2 = (x: number) => Math.round(x * 100) / 100;

interface Period {
  days: string[];
  daily: Base[];
  total: Base;
  adRows: AdRow[];
  orderDaily: Map<string, Partial<Base>>;
}

async function loadPeriod(orgId: string, storeIds: string[], from: string, to: string, f: DashboardFilters): Promise<Period> {
  const [orderDaily, adRows] = await Promise.all([fetchOrderDaily(storeIds, from, to, f), fetchAdRows(orgId, from, to)]);
  const byDay = new Map<string, AdRow[]>();
  for (const r of adRows) byDay.set(r.date, [...(byDay.get(r.date) ?? []), r]);
  const days = eachDay(from, to); // missing days are zero-filled so charts have a continuous x-axis
  const daily = days.map((d) => {
    const b = emptyBase();
    addBase(b, orderDaily.get(d) ?? {});
    addBase(b, adBase(byDay.get(d) ?? [], f.gstView, f.channels, f.categories));
    return b;
  });
  return { days, daily, total: sumBases(daily), adRows, orderDaily };
}

/** Spend-ratio metrics that mix all-order sales or all-channel spend with a partial denominator/numerator are not meaningful. */
const RATIO_KEYS = ["mer", "performance_mer", "cpa", "cac", "delivered_roas"] as const;
function maskRatios(v: MetricValues, keys: readonly string[]): MetricValues {
  const out = { ...v };
  for (const k of keys) out[k] = null;
  return out;
}
/** Ad spend cannot be split by payment mode, so with a COD/PREPAID filter spend ratios are hidden (null). */
function derive(b: Base, f: DashboardFilters): MetricValues {
  const v = deriveAll(b);
  return f.payment === "ALL" ? v : maskRatios(v, RATIO_KEYS);
}

const toSeries = (p: Period, f: DashboardFilters): SeriesPoint[] =>
  p.days.map((date, i) => ({ date, values: derive(p.daily[i], f) }));

/** Order metrics are channel-agnostic; only ad-side sums change, so recompute them for a slice of ad rows. */
function sliceValues(p: Period, f: DashboardFilters, platforms: string[], categories: string[]): MetricValues {
  const t = emptyBase();
  for (const d of p.days) addBase(t, p.orderDaily.get(d) ?? {});
  addBase(t, adBase(p.adRows, f.gstView, platforms, categories));
  // Per-slice: only platform-attributed ROAS is channel-specific; sales/spend ratios would reuse total sales.
  return maskRatios(deriveAll(t), RATIO_KEYS);
}

export async function getOverview(orgId: string, filters: DashboardFilters): Promise<OverviewData> {
  const org = await db.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const tz = org?.timezone ?? "Asia/Kolkata";
  const stores = await db.store.findMany({ where: { orgId }, select: { id: true, currency: true } });
  const storeIds = stores.map((s) => s.id);
  const cmp = resolveCompareRange(filters);
  const from = dayToDate(filters.from);
  const to = dayToDate(filters.to);

  const [cur, prev, payGroups, stateGroups, excluded, sync, pacing] = await Promise.all([
    loadPeriod(orgId, storeIds, filters.from, filters.to, filters),
    cmp ? loadPeriod(orgId, storeIds, cmp.from, cmp.to, filters) : Promise.resolve(null),
    storeIds.length
      ? db.order.groupBy({
          by: ["paymentMode"],
          where: orderWhere(storeIds, filters.from, filters.to, filters),
          _count: { _all: true },
          _sum: { netSales: true },
        })
      : Promise.resolve([]),
    storeIds.length
      ? db.order.groupBy({
          by: ["shipState", "rtoStatus"],
          where: orderWhere(storeIds, filters.from, filters.to, filters),
          _count: { _all: true },
          _sum: { netSales: true },
        })
      : Promise.resolve([]),
    filters.excludeFlagged && storeIds.length
      ? db.order.aggregate({
          where: {
            storeId: { in: storeIds }, isExcluded: true, orderDateIst: { gte: from, lte: to },
            ...(filters.payment !== "ALL" ? { paymentMode: filters.payment } : {}),
          },
          _count: { _all: true },
          _sum: { netSales: true },
        })
      : Promise.resolve(null),
    db.syncRun.findFirst({
      where: { orgId, finishedAt: { not: null } },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    }),
    getPacing(orgId, storeIds, tz),
  ]);

  const byChannel = {} as Record<Channel, MetricValues>;
  for (const c of CHANNELS) byChannel[c] = sliceValues(cur, filters, [c], filters.categories);
  const bySpendCategory = {} as Record<SpendCategory, MetricValues>;
  for (const c of CATEGORIES) bySpendCategory[c] = sliceValues(cur, filters, filters.channels, [c]);

  const paymentSplit: OverviewData["paymentSplit"] = {};
  for (const g of payGroups) paymentSplit[g.paymentMode] = { orders: g._count._all, netSales: r2(n(g._sum.netSales)) };

  const states = new Map<string, { orders: number; netSales: number; rto: number }>();
  for (const g of stateGroups) {
    const key = g.shipState?.trim() || "Unknown";
    const s = states.get(key) ?? { orders: 0, netSales: 0, rto: 0 };
    s.orders += g._count._all;
    s.netSales += n(g._sum.netSales);
    if (g.rtoStatus !== "NONE") s.rto += g._count._all;
    states.set(key, s);
  }
  const topStates = [...states.entries()]
    .map(([state, s]) => ({ state, orders: s.orders, netSales: r2(s.netSales), rtoPct: s.orders ? s.rto / s.orders : null }))
    .sort((a, b) => b.netSales - a.netSales)
    .slice(0, 8);

  return {
    filters,
    currency: stores[0]?.currency ?? "INR",
    range: { from: filters.from, to: filters.to },
    compareRange: cmp ?? undefined,
    current: derive(cur.total, filters),
    previous: prev ? derive(prev.total, filters) : undefined,
    series: toSeries(cur, filters),
    compareSeries: prev ? toSeries(prev, filters) : undefined,
    byChannel,
    bySpendCategory,
    paymentSplit,
    topStates,
    excluded: { orders: excluded?._count._all ?? 0, netSales: r2(n(excluded?._sum.netSales)) },
    pacing,
    lastSyncedAt: sync?.finishedAt ? sync.finishedAt.toISOString() : null,
  };
}

