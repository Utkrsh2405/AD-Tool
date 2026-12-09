import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { parseDateRange } from "@/lib/data/date-range";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { loadMof } from "@/server/mof-reports/query";
import { MofView } from "@/components/analysis-extra/mof-view";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function MofPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const header = <PageHeader title="Middle of funnel report" description="Where shoppers drop off between clicking your ad and buying." actions={<Link href="/reports/omni" className="text-sm text-accent hover:underline">Online vs offline</Link>} />;
  try {
    const rows = await loadMof(ctx.orgId, range);
    return (
      <div className="space-y-5">
        {header}
        {rows.length === 0 ? (
          <EmptyState title="No funnel data for this period" description="Add to cart and checkout counts come from your ad accounts. Connect Meta or Google, or pick a longer date range." />
        ) : <MofView rows={rows} />}
        <Card className="text-xs text-muted">Product page views are not collected yet, so the funnel starts at link clicks. Counts are as reported by the ad platforms. Website analytics (GA4) is coming soon.</Card>
      </div>
    );
  } catch (e) {
    console.error("[mof]", e instanceof Error ? e.message : e);
    return <div className="space-y-5">{header}<EmptyState title="We could not load this report" description="Please refresh the page." /></div>;
  }
}
