import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { getCmConfig } from "@/server/campaign-manager/config/settings";
import { PageHeader } from "@/components/ui/page-header";
import { TagManager, type TagRow, type TagCampaign } from "@/components/campaign-manager/tags/tag-manager";

export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const ctx = await requireOrgContext();
  const [tags, campaigns, cfg] = await Promise.all([
    db.campaignTag.findMany({ where: { orgId: ctx.orgId }, orderBy: { name: "asc" }, include: { _count: { select: { links: true } } } }),
    db.campaign.findMany({
      where: { adAccount: { orgId: ctx.orgId } },
      orderBy: { name: "asc" },
      take: 2000,
      select: { id: true, name: true, platform: true, status: true, tagLinks: { select: { tagId: true } } },
    }),
    getCmConfig(ctx.orgId),
  ]);
  const tagRows: TagRow[] = tags.map((t) => ({ id: t.id, name: t.name, color: t.color ?? "#64748b", kind: t.kind, count: t._count.links }));
  const rows: TagCampaign[] = campaigns.map((c) => ({ id: c.id, name: c.name, platform: c.platform, status: c.status, tagIds: c.tagLinks.map((l) => l.tagId) }));
  return (
    <div>
      <PageHeader
        title="Campaign tags"
        description="Label campaigns by owner, season or anything you like, then filter and group by those labels. Tags live inside AdPilot only. Nothing changes on Meta or Google."
      />
      <TagManager
        tags={tagRows}
        campaigns={rows}
        rules={cfg.autoTagRules}
        canEdit={hasRole(ctx.role, "MARKETER")}
        canDelete={hasRole(ctx.role, "ADMIN")}
      />
    </div>
  );
}
