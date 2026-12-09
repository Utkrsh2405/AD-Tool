import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { RegionTable } from "@/components/campaign-manager/performance/order-tables";
import { Note } from "@/components/campaign-manager/performance/notes";
import { loadRegions } from "@/server/campaign-manager/performance/query";
import { readParams } from "@/server/campaign-manager/performance/params";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const { range } = readParams(await searchParams);
  const rows = await loadRegions(ctx.orgId, range);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Region analysis"
        description="Where your orders and sales come from, by delivery state."
        actions={<Badge tone="soon">Ad spend by state: soon</Badge>}
      />
      <RegionTable rows={rows} />
      <Note>
        Orders and net sales come from your store (all channels, excluding flagged orders). Ad spend by state is not shown because Meta and Google region breakdowns are not stored yet, so we cannot say what you spent in each state. It needs a daily region breakdown sync from both platforms.
      </Note>
    </div>
  );
}
