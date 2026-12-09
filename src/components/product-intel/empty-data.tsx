import Link from "next/link";
import { PackageSearch } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { DemoCta } from "@/components/dashboard/demo-cta";

/** Shown when the org has no product ad data yet. Explains how to get some. */
export function NoProductData({ products, hasConnections }: { products: number; hasConnections: boolean }) {
  return (
    <EmptyState
      icon={PackageSearch}
      title="No product data yet"
      description={
        products === 0
          ? "Connect your Shopify store, then Meta and Google ads, and we will show spend, sales and ROAS for every product. Just want a look around? Try the sample data."
          : hasConnections
            ? "Your products are in, but no ad spend has been matched to them yet. It can take a sync or two after you connect your ad accounts. You can also try the sample data."
            : "Your products are in. Connect Meta or Google ads to see spend and ROAS for each one, or try the sample data."
      }
      actions={
        <>
          <Link href="/settings/connections" className={buttonClass("primary")}>Connect your accounts</Link>
          <DemoCta variant="secondary" />
        </>
      }
    />
  );
}
