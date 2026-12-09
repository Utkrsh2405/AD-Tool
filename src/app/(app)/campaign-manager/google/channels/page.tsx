import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { MetricTable } from "@/components/campaign-manager/performance/metric-table";
import { Note } from "@/components/campaign-manager/performance/notes";
import { loadChannelRows } from "@/server/campaign-manager/performance/query";
import { readParams } from "@/server/campaign-manager/performance/params";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const { range } = readParams(await searchParams);
  const d = await loadChannelRows(ctx.orgId, range);
  return (
    <div className="space-y-4">
      <PageHeader title="Google channel performance" description="Search, Shopping, Performance Max and other Google channels compared." />
      <MetricTable
        reportKey="cm-google-channels" caption={`Google channels, ${range.from} to ${range.to}`}
        rows={d.rows} total={d.total} nameHeader="Channel" noViews
        emptyTitle="No Google campaigns with data in this period"
      />
      <Note>Campaigns are grouped by the channel type Google reports for them. Campaigns without one show as Not set.</Note>
    </div>
  );
}
