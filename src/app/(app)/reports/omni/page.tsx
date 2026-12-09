import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { parseDateRange } from "@/lib/data/date-range";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { loadOmni } from "@/server/mof-reports/query";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function OmniPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const header = <PageHeader title="Online vs offline report" description="How much of your sales come from ads on the web, and how much from stores." actions={<Link href="/reports/mof" className="text-sm text-accent hover:underline">Funnel report</Link>} />;
  try {
    const d = await loadOmni(ctx.orgId, range);
    const total = d.online.revenue + (d.offline?.revenue ?? 0);
    const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "-");
    return (
      <div className="space-y-5">
        {header}
        <div className="grid gap-4 sm:grid-cols-2">
          <Card aria-label="Online sales">
            <h2 className="text-sm font-medium text-muted">Online (from your ads)</h2>
            <p className="mt-2 text-2xl font-semibold">{formatInr(d.online.revenue)}</p>
            <p className="mt-1 text-sm text-muted">{formatNumberIndian(d.online.orders)} orders on {formatInr(d.online.spend)} spend{d.offline ? `, ${pct(d.online.revenue)} of total` : ""}</p>
          </Card>
          {d.offline ? (
            <Card aria-label="Offline sales">
              <div className="flex items-center gap-2"><h2 className="text-sm font-medium text-muted">Offline (stores)</h2>{d.offline.simulated && <Badge tone="warning">Simulated</Badge>}</div>
              <p className="mt-2 text-2xl font-semibold">{formatInr(d.offline.revenue)}</p>
              <p className="mt-1 text-sm text-muted">{formatNumberIndian(d.offline.orders)} orders from {d.offline.events} uploaded events, {pct(d.offline.revenue)} of total</p>
            </Card>
          ) : (
            <Card aria-label="Offline sales">
              <div className="flex items-center gap-2"><h2 className="text-sm font-medium text-muted">Offline (stores)</h2><Badge tone="soon">Soon</Badge></div>
              <p className="mt-2 text-sm text-muted">Store sales are not connected yet. Once offline events are added, they will show here next to your online sales.</p>
            </Card>
          )}
        </div>
        {d.online.orders === 0 && !d.offline && <EmptyState title="No sales in this period" description="Pick a longer date range or connect an ad account." />}
        <Card className="text-xs text-muted">Online figures are platform-reported conversions and may differ from Shopify orders. Offline data is shown only when you have added offline events.</Card>
      </div>
    );
  } catch (e) {
    console.error("[omni]", e instanceof Error ? e.message : e);
    return <div className="space-y-5">{header}<EmptyState title="We could not load this report" description="Please refresh the page." /></div>;
  }
}
