import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { listFeedsForOrg, getFeedDetail } from "@/server/feeds/queries";
import { PageHeader } from "@/components/ui/page-header";
import { MappingView } from "@/components/catalog-manager/mapping/mapping-view";

export const dynamic = "force-dynamic";

export default async function MappingPage({ searchParams }: { searchParams: Promise<{ feed?: string }> }) {
  const ctx = await requireOrgContext();
  const { feed } = await searchParams;
  const feeds = await listFeedsForOrg(ctx.orgId);
  const id = feeds.find((f) => f.id === feed)?.id ?? feeds[0]?.id ?? null;
  const detail = id ? await getFeedDetail(ctx.orgId, id) : null;
  return (
    <div>
      <PageHeader title="Mapping" description="Match your feed's columns to AdPilot attributes, fill gaps with if/then rules, then check what Google and Meta require." />
      <MappingView feeds={feeds.map((f) => ({ id: f.id, name: f.name }))} feedId={id} cfg={detail?.cfg ?? null} canEdit={hasRole(ctx.role, "MARKETER")} canExport={hasRole(ctx.role, "ANALYST")} />
    </div>
  );
}
