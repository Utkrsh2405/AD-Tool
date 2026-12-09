import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { parseDateRange } from "@/lib/data/date-range";
import { PageHeader } from "@/components/ui/page-header";
import { AdsList } from "@/components/creative-manager/ads/ads-list";
import { listAdsForRange } from "@/server/creative-manager/ads-query";

export const dynamic = "force-dynamic";

export default async function CreativeAdsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v) ?? null; };
  const range = parseDateRange({ get: one });
  const ctx = await requireOrgContext();
  const rows = await listAdsForRange(ctx.orgId, range);
  return (
    <div>
      <PageHeader title="Ads" description={`Every ad with its results for ${range.from} to ${range.to}. Change the dates at the top of the page.`} />
      <AdsList rows={rows} canEdit={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
