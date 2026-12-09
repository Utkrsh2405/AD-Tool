import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getOrgSettings } from "@/server/org-settings";
import { getExtras, ENGINE_EVALUATES_CREATIVE_AD_RULES } from "@/server/automation/store";
import { PageHeader } from "@/components/ui/page-header";
import { CreativeAutomation } from "@/components/automation/creative-automation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation | Creative Manager" };

export default async function CreativeAutomationPage() {
  const ctx = await requireOrgContext();
  const [settings, extras] = await Promise.all([getOrgSettings(ctx.orgId), getExtras(ctx.orgId)]);
  const c = settings.creativeAutomation;
  return (
    <div>
      <PageHeader title="Automation" description="Keep your ads clean of waste: stock problems and creatives that lose money. You approve every change by default." />
      <CreativeAutomation
        canEdit={hasRole(ctx.role, "MARKETER")}
        isAdmin={hasRole(ctx.role, "ADMIN")}
        initial={{
          toggles: { autoPriceUpdate: c.autoPriceUpdate, pauseOutOfStockAds: c.pauseOutOfStockAds, stopLossCreatives: c.stopLossCreatives, stopLossAds: extras.creative.stopLossAds },
          frequency: extras.creative.frequency,
          autoApply: extras.creative.autoApply,
          engineActive: ENGINE_EVALUATES_CREATIVE_AD_RULES,
        }}
      />
    </div>
  );
}
