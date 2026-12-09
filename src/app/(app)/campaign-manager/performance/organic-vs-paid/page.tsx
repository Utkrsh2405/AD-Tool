import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TrafficTable } from "@/components/campaign-manager/performance/order-tables";
import { Note } from "@/components/campaign-manager/performance/notes";
import { loadOrganicVsPaid } from "@/server/campaign-manager/performance/query";
import { readParams } from "@/server/campaign-manager/performance/params";
import { formatInr } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const { range } = readParams(await searchParams);
  const d = await loadOrganicVsPaid(ctx.orgId, range);
  const paid = d.rows.filter((r) => r.key === "META_PAID" || r.key === "GOOGLE_PAID");
  const paidRev = paid.reduce((s, r) => s + r.revenue, 0);
  const paidShare = d.totalRev > 0 ? Math.round((paidRev / d.totalRev) * 100) : null;
  return (
    <div className="space-y-4">
      <PageHeader title="Organic vs paid" description="How much of your store sales come from ads and how much from everything else." />
      {d.totalOrders === 0 ? (
        <EmptyState title="No orders in this period" description="Orders from your store show up here once there are some in the selected dates." />
      ) : d.tagged === 0 ? (
        <EmptyState
          title="Your orders do not carry UTM tags yet"
          description="We tell paid and organic apart using the UTM tags on the page a customer landed on. None of your orders in this period have one, so everything would look organic. Turn on UTM tags for your ads and this page fills in."
        />
      ) : (
        <>
          {paidShare !== null && (
            <p className="text-sm">Ads drove about <strong>{paidShare}%</strong> of net sales ({formatInr(paidRev)} of {formatInr(d.totalRev)}) in this period. <span className="text-muted">Estimate, based on UTM tags.</span></p>
          )}
          <TrafficTable rows={d.rows} />
        </>
      )}
      <Note>
        This is an estimate. An order counts as paid when its landing page carried a Meta or Google UTM source. Orders with no UTM tag are shown as organic, direct or untagged, and some of them may really come from ads (for example customers who return later). Ad spend is the platform spend for the same dates.
      </Note>
    </div>
  );
}
