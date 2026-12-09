import { notFound } from "next/navigation";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getFeedDetail } from "@/server/feeds/queries";
import { PageHeader } from "@/components/ui/page-header";
import { FeedFlow } from "@/components/catalog-manager/feeds/feed-flow";

export const dynamic = "force-dynamic";

export default async function FeedPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrgContext();
  const { id } = await params;
  const d = await getFeedDetail(ctx.orgId, id);
  if (!d) notFound();
  return (
    <div>
      <PageHeader title={d.feed.name} description="Three steps: connect your products, choose what to include, then map the fields and download the file." />
      <FeedFlow feed={d.feed} cfg={d.cfg} logs={d.logs} canEdit={hasRole(ctx.role, "MARKETER")} canExport={hasRole(ctx.role, "ANALYST")} />
    </div>
  );
}
