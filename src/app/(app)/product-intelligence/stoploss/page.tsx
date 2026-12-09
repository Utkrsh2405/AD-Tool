import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { loadPage } from "@/server/product-stoploss/queries";
import { StoplossClient } from "@/components/product-stoploss/stoploss-client";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function StoplossPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const product = typeof sp.product === "string" ? sp.product : undefined;
  const data = await loadPage(ctx.orgId, product);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Product stoploss"
        description="Stop ads for products that keep spending without selling. AdPilot asks before it removes anything, and you can keep any product safe."
      />
      <StoplossClient data={data} canEdit={hasRole(ctx.role, "MARKETER")} canAdmin={hasRole(ctx.role, "ADMIN")} />
    </div>
  );
}
