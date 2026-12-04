import { AppShell } from "@/app/components/app-shell";
import { prisma } from "@/lib/prisma";
import { reportTypes } from "@/lib/reports/build";
import { isoDate, paramGetter, resolveDateRange, type SearchParamRecord } from "@/lib/view-params";
import { requireWorkspaceContext } from "@/lib/workspace-context";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParamRecord> }) {
  const params = await searchParams;
  const context = await requireWorkspaceContext(params);
  const { workspace } = context;
  const range = resolveDateRange(paramGetter(params));
  const recent = await prisma.report.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, name: true, reportType: true, format: true, status: true, createdAt: true, parameters: true },
  });

  return (
    <AppShell
      active="reports"
      title="Reports"
      user={context.user}
      memberships={context.memberships}
      workspace={workspace}
      role={context.membership.role}
    >
      <div className="page-heading">
        <div>
          <p className="eyebrow">REPORT EXPORTS</p>
          <h1>Reports</h1>
          <p className="muted">Download workspace data as CSV for spreadsheets and BI tools.</p>
        </div>
      </div>

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Export data</h2><p>Amounts use {workspace.currency}; other-currency records are excluded from summary and daily reports.</p></div></div>
        <form method="get" action="/api/reports/export" className="feature-form">
          <input type="hidden" name="workspace" value={workspace.id} />
          <label>Report
            <select name="type" defaultValue="summary">
              {Object.entries(reportTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Start date<input type="date" name="start" defaultValue={isoDate(range.rangeStart)} required /></label>
          <label>End date<input type="date" name="end" defaultValue={isoDate(range.rangeEnd)} required /></label>
          <label className="toggle-filter"><input type="checkbox" name="includeTest" /> Include test orders</label>
          <label className="toggle-filter"><input type="checkbox" name="includeCancelled" /> Include cancelled</label>
          <button className="button button-primary" type="submit">Download CSV</button>
        </form>
        <p className="form-hint">Ranges are capped at 365 days. Order exports include up to 50,000 orders.</p>
      </section>

      <section className="surface feature-section">
        <div className="surface-heading"><div><h2>Recent exports</h2><p>Last 20 exports in this workspace</p></div></div>
        {recent.length === 0 ? <p className="empty-copy">No exports yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Report</th><th>Type</th><th>Format</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>
              {recent.map((report) => (
                <tr key={report.id}>
                  <td>{report.name}</td>
                  <td>{reportTypes[report.reportType as keyof typeof reportTypes] ?? report.reportType}</td>
                  <td>{report.format}</td>
                  <td><span className={`status-pill ${report.status.toLowerCase()}`}>{report.status}</span></td>
                  <td>{report.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </AppShell>
  );
}
