import { db } from "@/server/db";
import type { Channel, PacingRow } from "@/lib/metrics/types";
import { addDays, dateToDay, dayToDate, shiftMonths, todayIn } from "./filters";

const PLATFORMS: (Channel | "TOTAL")[] = ["TOTAL", "META", "GOOGLE"];
const n = (v: unknown): number => (v == null ? 0 : Number(v));
const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Budget pacing for the current month in org tz. elapsed = completed days / days-in-month (today is partial, so excluded from both elapsed and the spend window).
 * Spend = campaign-level, GST-exclusive, all categories. Revenue: TOTAL = Shopify net sales (non-excluded orders),
 * META/GOOGLE = platform-reported purchase value. on_track = projected spend within +/-10% of budget.
 */
export async function getPacing(orgId: string, storeIds: string[], tz: string, now: Date = new Date()): Promise<PacingRow[]> {
  const today = todayIn(tz, now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const nextMonth = shiftMonths(monthStart, 1);
  const daysInMonth = Math.round((dayToDate(nextMonth).getTime() - dayToDate(monthStart).getTime()) / 86400000);
  const lastDay = addDays(today, -1);
  const elapsed = Math.min(1, (Number(today.slice(8, 10)) - 1) / daysInMonth);

  const [targets, ads, orders] = await Promise.all([
    db.target.findMany({ where: { orgId, month: dayToDate(monthStart) } }),
    db.insightDaily.groupBy({
      by: ["platform"],
      where: { orgId, level: "CAMPAIGN", date: { gte: dayToDate(monthStart), lte: dayToDate(lastDay) } },
      _sum: { spend: true, purchaseValue: true },
    }),
    storeIds.length
      ? db.order.aggregate({
          where: { storeId: { in: storeIds }, isExcluded: false, orderDateIst: { gte: dayToDate(monthStart), lte: dayToDate(lastDay) } },
          _sum: { netSales: true },
        })
      : Promise.resolve(null),
  ]);

  const spendBy: Record<string, number> = {};
  const pvBy: Record<string, number> = {};
  for (const a of ads) {
    spendBy[a.platform] = n(a._sum.spend);
    pvBy[a.platform] = n(a._sum.purchaseValue);
  }
  spendBy.TOTAL = n(spendBy.META) + n(spendBy.GOOGLE);
  pvBy.TOTAL = n(orders?._sum.netSales);

  return PLATFORMS.map((p): PacingRow => {
    const t = targets.find((x) => (p === "TOTAL" ? x.platform === null : x.platform === p));
    const spendToDate = r2(n(spendBy[p]));
    const revenueToDate = r2(n(pvBy[p]));
    const projectedSpend = elapsed > 0 ? r2(spendToDate / elapsed) : 0;
    const projectedRevenue = elapsed > 0 ? r2(revenueToDate / elapsed) : 0;
    const budget = t?.spendBudget != null ? Number(t.spendBudget) : null;
    let status: PacingRow["status"] = "no_target";
    if (budget != null && budget > 0) {
      const ratio = projectedSpend / budget;
      status = ratio > 1.1 ? "over" : ratio < 0.9 ? "under" : "on_track";
    }
    return {
      platform: p,
      monthStart: dateToDay(dayToDate(monthStart)),
      spendBudget: budget,
      spendToDate,
      elapsed,
      projectedSpend,
      revenueTarget: t?.revenueTarget != null ? Number(t.revenueTarget) : null,
      revenueToDate,
      projectedRevenue,
      roasTarget: t?.roasTarget != null ? Number(t.roasTarget) : null,
      status,
    };
  });
}
