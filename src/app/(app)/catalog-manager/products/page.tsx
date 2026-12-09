import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { listProducts, parseProductQuery } from "@/server/catalog-manager/products/query";
import { ProductsView } from "@/components/catalog-manager/products/products-view";

export const dynamic = "force-dynamic";
type SP = Record<string, string | string[] | undefined>;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const query = parseProductQuery(sp);
  const data = await listProducts(ctx.orgId, query);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Products"
        description="Everything that can go into your ads. Changes you make here are applied when products are sent to Meta and Google. Your Shopify store is never changed."
      />
      <ProductsView data={data} query={query} canEdit={hasRole(ctx.role, "MARKETER")} />
    </div>
  );
}
