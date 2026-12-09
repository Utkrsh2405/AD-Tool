import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { isAiConfigured } from "@/server/ai/client";
import { PageHeader } from "@/components/ui/page-header";
import { AiNotConfigured } from "@/components/ai/ai-not-configured";
import { GroupsTable } from "@/components/catalog-manager/titles/groups-table";
import { GenerateDialog } from "@/components/catalog-manager/titles/generate-dialog";
import { ReviewPanel } from "@/components/catalog-manager/titles/review-panel";
import { listGroups } from "@/server/catalog-manager/titles/groups";
import { listReviewRows } from "@/server/catalog-manager/titles/review-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Titles | Catalog Manager" };

export default async function TitlesPage() {
  const ctx = await requireOrgContext();
  const [groups, review, configured] = await Promise.all([listGroups(ctx.orgId), listReviewRows(ctx.orgId), isAiConfigured()]);
  const canEdit = hasRole(ctx.role, "MARKETER");
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Titles"
        description="Better product titles help your ads show to the right people. The AI suggests titles from your own product data. You approve each one, and nothing changes in your Shopify store."
        actions={<GenerateDialog groups={groups.map((g) => ({ id: g.id, name: g.name, platforms: g.platforms }))} canRun={canEdit} />}
      />
      {!configured && <AiNotConfigured />}
      <GroupsTable groups={groups} canEdit={canEdit} />
      <ReviewPanel rows={review.rows} counts={review.counts} canEdit={canEdit} />
    </div>
  );
}
