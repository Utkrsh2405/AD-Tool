import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { listCampaignsForRange, type CampaignListResult } from "@/server/campaign-manager/campaigns/query";
import { parseListQuery } from "@/server/campaign-manager/campaigns/metrics";
import { parseDateRange } from "@/lib/data/date-range";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CampaignTable } from "@/components/campaigns/campaign-table";
import { PageHeader } from "@/components/ui/page-header";
import { timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const range = parseDateRange({ get: (k) => (typeof sp[k] === "string" ? (sp[k] as string) : null) });
  const query = parseListQuery(sp);
  const canEdit = hasRole(ctx.role, "MARKETER");
  let data: CampaignListResult | null = null;
  try {
    data = await listCampaignsForRange(ctx.orgId, query, range);
  } catch (e) {
    console.error("campaign list failed", e);
  }
  return (
    <div>
      <PageHeader
        title="Campaigns"
        description={data ? `Results for the dates you picked. Last synced ${timeAgo(data.lastSync)}. Changes can take a few minutes to show on the platform.` : undefined}
        actions={canEdit && <Link href="/campaigns/new" className={buttonClass("primary")}>Create new campaign</Link>}
      />
      {data ? (
        <CampaignTable data={data} query={query} range={{ from: range.from, to: range.to }} canEdit={canEdit} />
      ) : (
        <EmptyState title="We could not load your campaigns" description="Something went wrong on our side. Your campaigns are safe. Please try again." actions={<Link href="/campaigns" className={buttonClass("secondary")}>Try again</Link>} />
      )}
    </div>
  );
}
