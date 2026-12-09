import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { MetricTable } from "@/components/campaign-manager/performance/metric-table";
import { Note } from "@/components/campaign-manager/performance/notes";
import { loadPlatformRows } from "@/server/campaign-manager/performance/query";
import { readParams } from "@/server/campaign-manager/performance/params";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const { range } = readParams(await searchParams);
  const d = await loadPlatformRows(ctx.orgId, range);
  return (
    <div className="space-y-4">
      <PageHeader title="Platform analysis" description="Meta and Google side by side, and how your spend splits between performance, branding and retention." />
      <MetricTable
        reportKey="cm-platform" caption={`Platforms, ${range.from} to ${range.to}`}
        rows={d.platforms} total={d.total} nameHeader="Platform" attribution noViews
      />
      <MetricTable
        reportKey="cm-bucket" title="By spend type" caption={`Spend types, ${range.from} to ${range.to}`}
        rows={d.categories} total={d.total} nameHeader="Spend type" noViews
        emptyTitle="No spend in this period"
      />
      <Note>
        Spend type comes from the bucket set on each campaign. Store orders, new customers and NCAC are estimates, matched from the UTM tags on your orders. Spend totals equal the dashboard for the same dates.
      </Note>
    </div>
  );
}
