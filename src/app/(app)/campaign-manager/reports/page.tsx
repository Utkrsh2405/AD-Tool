import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { MetricTable } from "@/components/campaign-manager/performance/metric-table";
import { Note } from "@/components/campaign-manager/performance/notes";
import { loadDayRows, loadEntityRows } from "@/server/campaign-manager/performance/query";
import { hrefWith, readParams } from "@/server/campaign-manager/performance/params";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const { range, platform } = readParams(sp);
  const by = sp.by === "campaign" ? "campaign" : "day";
  const name = platform === "GOOGLE" ? "Google" : "Meta";
  const ent = by === "campaign" ? await loadEntityRows(ctx.orgId, platform, "CAMPAIGN", range, true) : null;
  const data = ent ?? (await loadDayRows(ctx.orgId, platform, range));
  const tab = (id: string, label: string) => (
    <Link
      href={hrefWith("/campaign-manager/reports", sp, { by: id === "day" ? undefined : id })}
      aria-current={by === id ? "true" : undefined}
      className={`px-3 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${by === id ? "bg-surface2 font-medium text-fg" : "text-muted hover:text-fg"}`}
    >{label}</Link>
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports"
        description={`${name} ads results by day or by campaign. Switch the view for funnel, ROAS or orders.`}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted">Rows by</span>
            <div role="group" aria-label="Rows by" className="inline-flex overflow-hidden rounded-lg border border-border">{tab("day", "Day")}{tab("campaign", "Campaign")}</div>
          </div>
        }
      />
      {ent?.capped && <Note tone="warning">Showing the top {ent.rows.length} of {ent.count} campaigns by spend. The total row covers all of them.</Note>}
      <MetricTable
        reportKey={`cm-reports-${platform.toLowerCase()}-${by}`}
        caption={`${name} ads by ${by}, ${range.from} to ${range.to}`}
        rows={data.rows} total={data.total}
        nameHeader={by === "day" ? "Date" : "Campaign"}
        attribution showStatus={by === "campaign"}
        emptyTitle={`No ${name} results in this period`}
      />
      <Note>
        <Badge tone="warning" className="mr-1.5">Estimate</Badge>
        NCAC is spend divided by new customers whose order came from a {name} link (read from the UTM tags on the landing page). A new customer is the first order we have seen from that customer in your store. Orders without UTM tags cannot be matched, so NCAC can look higher than it really is. Platform orders and ROAS are what {name} reports. Spend totals equal the dashboard for the same dates.
      </Note>
    </div>
  );
}
