import type { CatalogPushProduct } from "@/lib/studio/meta-contract";

export interface MapProduct {
  id: string; shopifyId: string; title: string; handle: string; productType: string | null; vendor: string | null;
  imageUrl: string | null; minPrice: number; compareAtMax: number | null; totalInventory: number;
  shopDomain: string;
  variants: { shopifyId: string; sku: string | null; price: number; compareAtPrice: number | null; inventoryQty: number }[];
}
export interface MappedItem { item: CatalogPushProduct; warnings: string[] }

export const MAX_ITEMS_PER_RUN = 1000;
export const digits = (s: string): string => (s.match(/\d+$/)?.[0] ?? s.replace(/\D/g, ""));

export function retailerIdFor(productShopifyId: string, variantShopifyId?: string): string {
  return variantShopifyId ? `shopify_${digits(productShopifyId)}_${digits(variantShopifyId)}` : `shopify_${digits(productShopifyId)}`;
}
/** The product number inside a retailer id like shopify_123_456 (or null). */
export function productDigitsFromRetailerId(r: string): string | null {
  const m = /^shopify_(\d+)/.exec(r);
  return m ? m[1] : null;
}

/** One Meta item per variant. Price on Meta is the regular price; a cheaper current price becomes the sale price. Pure. */
export function mapProducts(products: MapProduct[]): MappedItem[] {
  const out: MappedItem[] = [];
  for (const p of products) {
    const url = `https://${p.shopDomain}/products/${p.handle}`;
    const variants = p.variants.length > 0 ? p.variants : [{ shopifyId: "", sku: null, price: p.minPrice, compareAtPrice: p.compareAtMax, inventoryQty: p.totalInventory }];
    for (const v of variants) {
      const warnings: string[] = [];
      const price = v.price;
      const compare = v.compareAtPrice && v.compareAtPrice > price ? v.compareAtPrice : null;
      if (!p.imageUrl) warnings.push("No picture. Meta will reject this item.");
      if (!(price > 0)) warnings.push("Price is missing or zero.");
      if (!p.title.trim()) warnings.push("Title is missing.");
      if (v.inventoryQty <= 0) warnings.push("Out of stock. It will show as sold out.");
      const description = [p.title, p.productType, p.vendor].filter(Boolean).join(" - ").slice(0, 500);
      out.push({
        warnings,
        item: {
          productId: p.id,
          retailerId: retailerIdFor(p.shopifyId, v.shopifyId || undefined),
          title: p.title.slice(0, 150), description: description || p.title, url, imageUrl: p.imageUrl ?? "",
          price: compare ?? price, ...(compare ? { salePrice: price } : {}),
          availability: v.inventoryQty > 0 ? "in stock" : "out of stock", condition: "new",
          brand: p.vendor ?? undefined, category: p.productType ?? undefined,
        },
      });
    }
  }
  return out;
}

/** Splits pasted ids / SKUs / retailer ids. */
export function parseTokens(text: string, max = 500): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean))].slice(0, max);
}
