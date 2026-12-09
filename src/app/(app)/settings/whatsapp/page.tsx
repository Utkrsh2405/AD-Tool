import type { Metadata } from "next";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getHub } from "@/server/integrations-hub/store";
import { PageHeader } from "@/components/ui/page-header";
import { WhatsappForm } from "@/components/settings-extra/whatsapp-form";

export const metadata: Metadata = { title: "WhatsApp" };
export const dynamic = "force-dynamic";

export default async function WhatsappPage() {
  const ctx = await requireOrgContext();
  const { whatsapp } = await getHub(ctx.orgId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="WhatsApp alerts" description="Choose who gets alerts and daily digests on WhatsApp." />
      <WhatsappForm
        initial={{ numbers: whatsapp.numbers, optInAlerts: whatsapp.optInAlerts, optInDigests: whatsapp.optInDigests, prefs: whatsapp.prefs }}
        canEdit={hasRole(ctx.role, "ADMIN")}
      />
    </div>
  );
}
