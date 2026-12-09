import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { loadImageConfig, sampleProductImage } from "@/server/catalog-manager/configuration/load";
import { ImageConfigForm } from "@/components/catalog-manager/configuration/image-config-form";

export const dynamic = "force-dynamic";

export default async function ConfigurationPage() {
  const ctx = await requireOrgContext();
  const [config, sample] = await Promise.all([loadImageConfig(ctx.orgId), sampleProductImage(ctx.orgId)]);
  return (
    <div className="space-y-4">
      <PageHeader title="Catalog Configuration" description="Choose how product pictures are sized for your ads." />
      <ImageConfigForm initial={config} sample={sample} canEdit={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
