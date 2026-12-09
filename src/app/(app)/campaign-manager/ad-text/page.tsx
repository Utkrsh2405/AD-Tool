import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { listCampaigns, listRotations } from "@/server/ad-text/store";
import { AdTextStudio } from "@/components/ad-text/ad-text-studio";

export const dynamic = "force-dynamic";

export default async function AdTextPage() {
  const ctx = await requireOrgContext();
  const [campaigns, rotations] = await Promise.all([listCampaigns(ctx.orgId), listRotations(ctx.orgId)]);
  return (
    <div>
      <PageHeader
        title="Ad text"
        description="Plan several versions of your headline and text for a campaign and how they should rotate. This is a plan kept inside AdPilot. Nothing is changed on Meta or Google. Download the plan as a CSV to use there."
      />
      <AdTextStudio campaigns={campaigns} rotations={rotations} canEdit={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
