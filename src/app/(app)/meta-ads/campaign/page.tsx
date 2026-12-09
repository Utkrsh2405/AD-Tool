import { CampaignBuilder } from "@/components/meta-studio/campaign-builder";
import { emptyBuilderForm } from "@/components/meta-studio/build-spec";
import { getShell, loadBuilderData } from "@/server/meta-studio/loaders";
import { requireOrgContext } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function CampaignBuilderPage({ searchParams }: { searchParams: Promise<{ draft?: string; basket?: string }> }) {
  const shell = await getShell();
  const org = await requireOrgContext();
  const sp = await searchParams;
  if (!shell.acct) return null;
  const data = await loadBuilderData(shell.acct, org.orgId, sp.draft, emptyBuilderForm(shell.acct.pixelId ?? "", shell.acct.pageId ?? ""));
  return <CampaignBuilder key={data.initial?.draftId ?? "new"} data={data} canEdit={shell.canEdit} importBasket={sp.basket === "1"} />;
}
