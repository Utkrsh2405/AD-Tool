import type { Metadata } from "next";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getConnectHubStatus } from "@/server/connect/status";
import { getHub } from "@/server/integrations-hub/store";
import { PageHeader } from "@/components/ui/page-header";
import { IntegrationsLayout } from "@/components/integrations/integrations-layout";

export const metadata: Metadata = { title: "Integrations" };
export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const ctx = await requireOrgContext();
  const [{ platforms }, hub] = await Promise.all([getConnectHubStatus(ctx.orgId), getHub(ctx.orgId)]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Integrations" description="Connect your accounts and open the tools you use. Only Meta, Google Ads and Shopify can be connected today; the rest are marked Soon." />
      <IntegrationsLayout statuses={platforms} notifyMe={Object.keys(hub.notifyMe)} canEdit={hasRole(ctx.role, "MARKETER")} canConnect={hasRole(ctx.role, "ADMIN")} />
    </div>
  );
}
