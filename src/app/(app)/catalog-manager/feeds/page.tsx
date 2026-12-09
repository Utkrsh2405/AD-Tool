import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { listFeedsForOrg } from "@/server/feeds/queries";
import { PageHeader } from "@/components/ui/page-header";
import { FeedList } from "@/components/catalog-manager/feeds/feed-list";

export const dynamic = "force-dynamic";

export default async function FeedsPage() {
  const ctx = await requireOrgContext();
  const [feeds, stores] = await Promise.all([
    listFeedsForOrg(ctx.orgId),
    db.store.findMany({ where: { orgId: ctx.orgId }, select: { id: true, shopName: true, shopDomain: true }, orderBy: { shopDomain: "asc" } }),
  ]);
  return (
    <div>
      <PageHeader title="Feeds" description="Pull your products, choose which ones to include and match them to what Google and Meta expect. Nothing is changed on Shopify or sent to ad platforms from here." />
      <FeedList feeds={feeds} stores={stores.map((s) => ({ id: s.id, name: s.shopName ?? s.shopDomain }))} canEdit={hasRole(ctx.role, "MARKETER")} canDelete={hasRole(ctx.role, "ADMIN")} />
    </div>
  );
}
