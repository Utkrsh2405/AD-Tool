import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { parseDateRange } from "@/lib/data/date-range";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { DemoBadge } from "@/components/demo/demo-badge";
import { orgHasDemoData } from "@/server/demo/guard";
import { ensureDemoBreakdowns } from "@/server/breakdowns/demo";
import { loadBreakdown } from "@/server/breakdowns/query";
import { DIMENSIONS, DIMENSION_LABEL, insightLine, parseWastedThreshold, type BreakdownDimension } from "@/lib/breakdowns/analyze";
import { BreakdownView } from "@/components/analysis-extra/breakdown-view";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function BreakdownsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => one(sp[k]) ?? null });
  const tab = (DIMENSIONS as readonly string[]).includes(one(sp.tab) ?? "") ? (one(sp.tab) as BreakdownDimension) : "AUDIENCE";
  const platform = one(sp.platform) === "META" ? "META" : one(sp.platform) === "GOOGLE" ? "GOOGLE" : undefined;
  const wasted = parseWastedThreshold(one(sp.wasted));
  const header = (demo: boolean) => (
    <PageHeader title="Audience, region and keyword analysis" description="See which groups of people, places and searches make money, and which only use up your budget."
      actions={demo ? <DemoBadge /> : <Link href="/product-intelligence/analytics" className="text-sm text-accent hover:underline">Product analytics</Link>} />
  );
  try {
    const demo = await orgHasDemoData(ctx.orgId);
    if (demo) await ensureDemoBreakdowns(ctx.orgId);
    const forceGoogle = tab === "KEYWORD" || tab === "SEARCH_TERM";
    const rows = await loadBreakdown(ctx.orgId, tab, range, forceGoogle ? "GOOGLE" : platform, wasted);
    const tabs = DIMENSIONS.map((d) => ({ id: d, label: d === "SEARCH_TERM" ? "Search term (Google)" : d === "KEYWORD" ? "Keyword (Google)" : DIMENSION_LABEL[d] }));
    return (
      <div className="space-y-5">
        {header(demo)}
        <BreakdownView tab={tab} tabs={tabs} rows={rows} insight={insightLine(tab, rows, wasted)} platform={platform ?? ""} wasted={wasted} />
        <p className="text-xs text-muted">Numbers are as reported by the ad platforms and may differ slightly from Ads Manager. Dates are in IST.</p>
      </div>
    );
  } catch (e) {
    console.error("[breakdowns]", e instanceof Error ? e.message : e);
    return <div className="space-y-5">{header(false)}<EmptyState title="We could not load this report" description="Please refresh the page. If it keeps happening, check your ad connections." /></div>;
  }
}
