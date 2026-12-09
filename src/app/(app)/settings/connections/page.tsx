import { getAppOrigin } from "@/server/url";
import { Suspense } from "react";
import { getPlatformSetupStatus } from "@/server/setup-status";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getConnectHubStatus } from "@/server/connect/status";
import { PageHeader } from "@/components/ui/page-header";
import { Flash } from "@/components/setup/flash";
import { ConnectHub } from "@/components/connect/connect-hub";

export const dynamic = "force-dynamic";

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ connect?: string; error?: string; connected?: string }> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const { platforms, hasDemo } = await getConnectHubStatus(ctx.orgId);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {sp.connected && !sp.error && <Suspense fallback={null}><Flash /></Suspense>}
      <PageHeader title="Connect your accounts" description="Three quick steps. Each one tells you exactly what to click." />
      <ConnectHub
        appUrl={await getAppOrigin()}
        platforms={platforms}
        hasDemo={hasDemo}
        isAdmin={hasRole(ctx.role, "ADMIN")}
        initialConnect={sp.connect ?? sp.connected}
        initialError={sp.error}
      />
    </div>
  );
}
