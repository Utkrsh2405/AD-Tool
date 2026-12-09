import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import type { CampaignDraftSpec } from "@/lib/campaigns/types";
import { PageHeader } from "@/components/ui/page-header";
import { Wizard } from "@/components/launcher/wizard";
import type { WizardOptions } from "@/components/launcher/state";

export const dynamic = "force-dynamic";

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const ctx = await requireOrgContext();
  const { draft: draftId } = await searchParams;
  const canEdit = hasRole(ctx.role, "MARKETER");
  if (!canEdit) {
    return <p className="text-sm text-muted">Creating campaigns needs the Marketer role or higher. <Link href="/campaigns" className="text-accent underline">Back to campaigns</Link></p>;
  }
  const [accounts, syncs, assets, draft] = await Promise.all([
    db.adAccount.findMany({ where: { orgId: ctx.orgId, isEnabled: true, isMcc: false }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }),
    db.productSetSync.findMany({
      where: { productSet: { orgId: ctx.orgId }, googleCustomLabel: { not: null }, googleLabelValue: { not: null } },
      include: { productSet: { select: { id: true, name: true, memberCount: true } } },
    }),
    db.creativeAsset.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, take: 300 }),
    draftId ? db.campaignDraft.findFirst({ where: { id: draftId, orgId: ctx.orgId } }) : null,
  ]);

  const options: WizardOptions = {
    accounts: accounts
      .filter((a) => a.platform === "META" || a.platform === "GOOGLE")
      .map((a) => ({ id: a.id, name: a.name, externalId: a.externalId, platform: a.platform as "META" | "GOOGLE", pageId: a.pageId, pixelId: a.pixelId, merchantCenterId: a.merchantCenterId })),
    labelSets: syncs.map((s) => ({ id: s.productSet.id, name: s.productSet.name, memberCount: s.productSet.memberCount, slot: s.googleCustomLabel ?? "", value: s.googleLabelValue ?? "" })),
    assets: assets.map((a) => ({ id: a.id, kind: a.kind as "IMAGE" | "VIDEO", name: a.name, url: a.url, width: a.width, height: a.height })),
  };
  const locked = draft && ["PUBLISHING", "PUBLISHED"].includes(draft.status);

  return (
    <div>
      <PageHeader title="New campaign" description="Set up once, publish to Meta and Google together. Your progress is saved automatically, so you can leave and come back." />
      {locked ? (
        <p className="text-sm">This draft has already been {draft.status === "PUBLISHED" ? "published" : "sent"}. <Link href="/campaigns" className="text-accent underline">See your campaigns</Link></p>
      ) : (
        <Wizard options={options} canPublish={canEdit} draft={draft ? { id: draft.id, spec: draft.spec as unknown as CampaignDraftSpec } : undefined} />
      )}
    </div>
  );
}
