import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { listAssets } from "@/server/creatives/assets";
import { AssetLibrary } from "@/components/creative-manager/assets/asset-library";

export const dynamic = "force-dynamic";

export default async function AssetLibraryPage() {
  const ctx = await requireOrgContext();
  const assets = await listAssets(ctx.orgId);
  return (
    <div>
      <PageHeader title="Ad Asset Library" description="Your images and videos, ready to use in any ad on Meta or Google." />
      <AssetLibrary assets={assets} canEdit={hasRole(ctx.role, "MARKETER")} isAdmin={hasRole(ctx.role, "ADMIN")} />
    </div>
  );
}
