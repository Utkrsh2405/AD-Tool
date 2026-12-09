import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { CreativeView } from "@/components/campaign-manager/performance/creative-view";
import { Note, NoAdsConnected } from "@/components/campaign-manager/performance/notes";
import { loadCreativeAnalysis } from "@/server/campaign-manager/performance/query";
import { readParams } from "@/server/campaign-manager/performance/params";
import { formatInr } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const { range, platform } = readParams(await searchParams);
  const name = platform === "GOOGLE" ? "Google" : "Meta";
  const d = await loadCreativeAnalysis(ctx.orgId, platform, range);
  const gap = Math.abs(d.campaignSpend - d.total.spend);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Creative analysis"
        description="Compare carousel, video and newsfeed creatives, then open a type to see each creative."
        actions={<Badge tone="neutral">{name} ads</Badge>}
      />
      {!d.hasData ? (
        <NoAdsConnected platform={name} />
      ) : (
        <>
          <CreativeView buckets={d.buckets} creatives={d.creatives} total={d.total} platformName={name} />
          {gap > 1 && (
            <Note tone="warning">
              Ad-level spend is {formatInr(d.total.spend)} but campaign-level spend is {formatInr(d.campaignSpend)} for these dates. {name} sometimes reports a part of spend only at campaign level, so this page can be lower than the dashboard.
            </Note>
          )}
        </>
      )}
      <Note>
        Creative types are grouped from how each ad is built: catalog and carousel ads are Smart Carousel, video is Video, single images are Newsfeed, everything else is Other. Orders and ROAS are what {name} reports.
      </Note>
    </div>
  );
}
