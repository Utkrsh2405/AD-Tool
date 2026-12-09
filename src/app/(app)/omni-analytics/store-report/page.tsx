import { Store } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/format";
import { getStoreReport } from "@/server/omni/queries";
import { resolveRange } from "@/server/omni/range";
import { RangeLinks } from "@/components/omni/range-links";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const r = await resolveRange(ctx.orgId, await searchParams);
  const rows = await getStoreReport(ctx.orgId, r.from, r.to);
  return (
    <div>
      <PageHeader title="Store Report" description="How each physical store or location is doing." />
      <RangeLinks base="/omni-analytics/store-report" {...r} />
      {rows.length === 0 ? (
        <EmptyState icon={Store} title="No offline sales yet" description={<>This report fills in when point-of-sale orders reach your Shopify store. Store visits and cost per visit from ad platforms are not connected yet. <Badge tone="soon">Soon</Badge></>} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Offline sales by location</caption>
            <thead className="bg-surface2 text-left text-xs text-muted"><tr><th scope="col" className="px-3 py-2">Location</th><th scope="col" className="px-3 py-2 text-right">Orders</th><th scope="col" className="px-3 py-2 text-right">Net sales</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.location} className="border-t border-border"><td className="px-3 py-2">{x.location}</td><td className="px-3 py-2 text-right">{x.orders}</td><td className="px-3 py-2 text-right">{formatInr(x.netSales)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
