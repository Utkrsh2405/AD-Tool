import type { Metadata } from "next";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getHub } from "@/server/integrations-hub/store";
import { PageHeader } from "@/components/ui/page-header";
import { CurrencyForm } from "@/components/settings-extra/currency-form";

export const metadata: Metadata = { title: "Report currency" };
export const dynamic = "force-dynamic";

export default async function ReportSettingsPage() {
  const ctx = await requireOrgContext();
  const hub = await getHub(ctx.orgId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Report currency" description="Save the currency and rate you prefer. This is stored for now and is not yet applied to report screens, which still show rupees." />
      <CurrencyForm initial={hub.reportCurrency} today={new Date().toISOString().slice(0, 10)} canEdit={hasRole(ctx.role, "ADMIN")} />
    </div>
  );
}
