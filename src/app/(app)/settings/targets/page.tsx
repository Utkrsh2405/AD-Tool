import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { TargetsForm, type TargetValues, type Actuals } from "@/components/settings/targets-form";
import { PageHeader } from "@/components/ui/page-header";

export const dynamic = "force-dynamic";

export default async function TargetsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.orgId }, select: { timezone: true } });
  const currentMonth = new Intl.DateTimeFormat("en-CA", { timeZone: org.timezone }).format(new Date()).slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : currentMonth;

  const rows = await db.target.findMany({ where: { orgId: ctx.orgId, month: new Date(`${month}-01T00:00:00.000Z`) } });
  const blank = { spendBudget: "", revenueTarget: "", roasTarget: "" };
  const values: TargetValues = { TOTAL: { ...blank }, META: { ...blank }, GOOGLE: { ...blank } };
  for (const r of rows) {
    values[(r.platform ?? "TOTAL") as keyof TargetValues] = {
      spendBudget: r.spendBudget ? String(Number(r.spendBudget)) : "",
      revenueTarget: r.revenueTarget ? String(Number(r.revenueTarget)) : "",
      roasTarget: r.roasTarget ? String(Number(r.roasTarget)) : "",
    };
  }

  const start = new Date(`${month}-01T00:00:00.000Z`);
  const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const grouped = await db.insightDaily.groupBy({
    by: ["platform"],
    where: { orgId: ctx.orgId, level: "CAMPAIGN", date: { gte: start, lt: next } },
    _sum: { spend: true, purchaseValue: true },
  });
  const actuals: Actuals = { TOTAL: { spend: 0, revenue: 0 }, META: { spend: 0, revenue: 0 }, GOOGLE: { spend: 0, revenue: 0 } };
  for (const g of grouped) {
    const sp = Number(g._sum.spend ?? 0);
    const rv = Number(g._sum.purchaseValue ?? 0);
    actuals.TOTAL.spend += sp;
    actuals.TOTAL.revenue += rv;
    if (g.platform === "META" || g.platform === "GOOGLE") actuals[g.platform] = { spend: sp, revenue: rv };
  }
  const daysInMonth = Math.round((next.getTime() - start.getTime()) / 86_400_000);
  const todayDay = Number(new Intl.DateTimeFormat("en-CA", { timeZone: org.timezone }).format(new Date()).slice(8, 10));
  const dayOfMonth = month < currentMonth ? daysInMonth : month > currentMonth ? 0 : todayDay;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Monthly targets" description="Set a budget and goals so your dashboard can tell you if you are on track." />
      {/* key forces a fresh form state when the month changes */}
      <TargetsForm key={month} month={month} currentMonth={currentMonth} values={values} canEdit={hasRole(ctx.role, "ADMIN")} actuals={actuals} dayOfMonth={dayOfMonth} daysInMonth={daysInMonth} />
    </div>
  );
}
