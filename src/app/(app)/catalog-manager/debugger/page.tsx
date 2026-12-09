import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { DebuggerView } from "@/components/catalog-manager/debugger/debugger-view";

export const dynamic = "force-dynamic";

export default async function DebuggerPage() {
  const ctx = await requireOrgContext();
  const runs = await db.feedParseRun.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, take: 8, select: { parseId: true, inputUrl: true, status: true, createdAt: true } });
  return (
    <div>
      <PageHeader title="Catalog debugger" description="Paste your store address or a feed link to see how we read it: format, product count, missing details and errors. Share the Parse ID with support." />
      <DebuggerView recent={runs.map((r) => ({ parseId: r.parseId, inputUrl: r.inputUrl ?? "", status: r.status, createdAt: r.createdAt.toISOString() }))} canRun={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
