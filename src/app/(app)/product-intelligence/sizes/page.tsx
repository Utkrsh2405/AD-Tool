import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { getCoreSizes, loadSizeRows } from "@/server/size-availability/query";
import { SizeView } from "@/components/analysis-extra/size-view";

export const dynamic = "force-dynamic";

export default async function SizesPage() {
  const ctx = await requireOrgContext();
  const header = <PageHeader title="Core size availability" description="Find products you are advertising while their main sizes are sold out." />;
  try {
    const core = await getCoreSizes(ctx.orgId);
    const { rows, productsWithoutSizes } = await loadSizeRows(ctx.orgId, core);
    const flagged = rows.filter((r) => r.flagged);
    return (
      <div className="space-y-5">
        {header}
        <Card role="status" className="text-sm">
          {flagged.length
            ? `${flagged.length} product${flagged.length > 1 ? "s are" : " is"} still running ads while most core sizes are out of stock. Pause them or exclude them from ads before more money is wasted. We never change your ads on our own.`
            : rows.length ? "No advertised product has its core sizes mostly sold out." : "No size data yet."}
          {" "}<Link href="/product-intelligence/stoploss" className="text-accent hover:underline">Open stop loss</Link>
        </Card>
        {rows.length === 0 ? (
          <EmptyState title="No size information found" description="Connect Shopify and sync products. We read sizes from variant names like S, M, L, XL or 7, 8, 9." />
        ) : (
          <SizeView rows={rows} core={core} canEdit={hasRole(ctx.role, "MARKETER")} />
        )}
        {productsWithoutSizes > 0 && <p className="text-xs text-muted">{productsWithoutSizes} products have no size variants and are not shown. Sizes are read from variant names, so unusual names may be missed.</p>}
      </div>
    );
  } catch (e) {
    console.error("[sizes]", e instanceof Error ? e.message : e);
    return <div className="space-y-5">{header}<EmptyState title="We could not load size data" description="Please refresh the page." /></div>;
  }
}
