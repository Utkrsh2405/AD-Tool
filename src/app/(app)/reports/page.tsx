import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { dateToDay } from "@/server/analytics/filters";
import { presetRange, shiftMonths, todayIn } from "@/server/analytics/filters";
import { SCHEDULE_PRESETS, cadenceOf } from "@/server/reports/cron";
import { Card } from "@/components/ui/card";
import { FileText } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ReportCard } from "@/components/reports/report-card";
import { SchedulesList, type ScheduleRow } from "@/components/reports/schedules-list";
import { timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

const NAMES: Record<string, string> = { DSR: "Daily Sales Report", MOM_EXECUTIVE: "Month-over-Month Executive View", PRODUCT_CREATIVE_MATRIX: "Product & Creative Matrix", CUSTOM: "Custom report" };
const WHEN = { daily: SCHEDULE_PRESETS.daily.label, weekly: SCHEDULE_PRESETS.weekly.label, monthly: SCHEDULE_PRESETS.monthly.label };
const STATUS: Record<string, string> = { SUCCESS: "Ready", FAILED: "Failed", RUNNING: "Building", QUEUED: "Waiting", RATE_LIMITED: "Waiting" };

export default async function ReportsPage() {
  const ctx = await requireOrgContext();
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.orgId }, select: { timezone: true } });
  const now = new Date();
  const today = todayIn(org.timezone, now);
  const week = presetRange("7d", org.timezone, now);
  const month = presetRange("30d", org.timezone, now);
  const momFrom = shiftMonths(`${today.slice(0, 7)}-01`, -5);

  const [schedules, runs] = await Promise.all([
    db.reportSchedule.findMany({ where: { report: { orgId: ctx.orgId } }, include: { report: { select: { kind: true } } }, orderBy: { id: "asc" } }),
    db.reportRun.findMany({ where: { report: { orgId: ctx.orgId } }, include: { report: { select: { kind: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const rows: ScheduleRow[] = schedules.map((s) => ({
    id: s.id,
    report: NAMES[s.report.kind] ?? "Report",
    when: WHEN[cadenceOf(s.cron)],
    formats: s.formats.join(", "),
    recipients: s.recipients.join(", "),
    hasWebhook: !!s.webhookUrl,
    enabled: s.isEnabled,
    last: s.lastRunAt ? timeAgo(s.lastRunAt) : "not yet",
  }));
  const canSchedule = hasRole(ctx.role, "MARKETER");
  const isAdmin = hasRole(ctx.role, "ADMIN");

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Download your numbers as Excel, CSV or PDF, or get them by email on a schedule. Figures match your dashboard." />
      <ReportCard kind="DSR" title="Daily Sales Report" description="Day by day: spend by channel and category, orders, gross and net revenue, MER and pacing against your target."
        defaultFrom={week.from} defaultTo={week.to} today={today} canSchedule={canSchedule} isAdmin={isAdmin} />
      <ReportCard kind="MOM_EXECUTIVE" title="Month-over-Month Executive View" description="Net sales, orders, AOV, spend, MER, CAC and new-customer share by month, with top products and creatives."
        defaultFrom={momFrom} defaultTo={today} fixedRange today={today} canSchedule={canSchedule} isAdmin={isAdmin} />
      <ReportCard kind="PRODUCT_CREATIVE_MATRIX" title="Product & Creative Matrix" description="Top-selling products, Google Shopping spend by product, creatives showing ad fatigue, and spend with no purchases."
        defaultFrom={month.from} defaultTo={month.to} today={today} canSchedule={canSchedule} isAdmin={isAdmin} />

      <Card className="space-y-3">
        <h2 className="text-base font-semibold">Scheduled reports</h2>
        <SchedulesList rows={rows} canEdit={canSchedule} isAdmin={isAdmin} />
      </Card>

      <Card className="space-y-3">
        <h2 className="text-base font-semibold">Recent downloads</h2>
        {runs.length === 0 ? <EmptyState icon={FileText} title="No downloads yet" description="Files you download or schedule show up here for re-download." className="py-8" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted">
                <th scope="col" className="py-2 pr-4 font-medium">Report</th><th scope="col" className="pr-4 font-medium">Period</th>
                <th scope="col" className="pr-4 font-medium">File</th><th scope="col" className="pr-4 font-medium">Created</th><th scope="col" className="font-medium">Status</th>
              </tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-surface2/60">
                    <td className="py-2 pr-4">{NAMES[r.report.kind]}</td>
                    <td className="pr-4 tabular-nums">{dateToDay(r.periodStart)} to {dateToDay(r.periodEnd)}</td>
                    <td className="pr-4">{r.format}</td>
                    <td className="pr-4 text-muted">{timeAgo(r.createdAt)}</td>
                    <td>
                      {r.status === "SUCCESS" ? <a className="text-accent underline" href={`/api/reports/${r.id}/download`}>Download</a>
                        : <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.status === "FAILED" ? "bg-danger/10 text-danger" : "bg-surface2 text-muted"}`} title={r.error ?? undefined}>{STATUS[r.status]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-muted">Amounts in PDF files are written as Rs, L (lakh) and Cr (crore) because PDFs cannot embed the rupee sign here. Excel and CSV use full numbers.</p>
    </div>
  );
}
