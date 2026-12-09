import { db } from "@/server/db";
import { metaPaginate } from "./client";

interface MetaItem {
  id: string;
  retailer_id?: string;
  retailer_product_group_id?: string;
  url?: string;
  availability?: string;
}

const lastNumeric = (s: string | undefined | null): string | undefined => s?.match(/(\d{5,})\s*$/)?.[1];

/**
 * Parses Shopify ids out of a Meta retailer_id.
 * "shopify_IN_123456789_987654321" -> product 123456789, variant 987654321.
 * A single trailing number is treated as the product id. Returns {} when nothing looks numeric.
 */
export function parseShopifyIdsFromRetailerId(retailerId: string): { productId?: string; variantId?: string } {
  const m = retailerId.match(/(?:^|[_\-:])(\d{5,})[_\-:](\d{5,})\s*$/);
  if (m) return { productId: m[1], variantId: m[2] };
  const single = lastNumeric(retailerId);
  return single ? { productId: single } : {};
}

function handleFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const m = new URL(url).pathname.match(/\/products\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the Meta catalog's items (filled by Shopify's channel/feed) and records how each maps to our
 * Product rows. Never replaces or edits catalog items. Unmatched items are stored with productId = null.
 */
export async function syncCatalogItemMap(catalogId: string): Promise<{ mapped: number; unmatched: number }> {
  const catalog = await db.catalog.findUniqueOrThrow({
    where: { id: catalogId },
    include: { connection: { select: { id: true, orgId: true } } },
  });
  const products = await db.product.findMany({
    where: { store: { orgId: catalog.connection.orgId } },
    select: { id: true, shopifyId: true, handle: true, variants: { select: { shopifyId: true } } },
  });
  const byProduct = new Map<string, string>();
  const byVariant = new Map<string, string>();
  const byHandle = new Map<string, string>();
  for (const p of products) {
    const pn = lastNumeric(p.shopifyId) ?? p.shopifyId;
    byProduct.set(pn, p.id);
    byHandle.set(p.handle.toLowerCase(), p.id);
    for (const v of p.variants) byVariant.set(lastNumeric(v.shopifyId) ?? v.shopifyId, p.id);
  }

  const started = new Date();
  let mapped = 0;
  let unmatched = 0;
  for await (const page of metaPaginate<MetaItem>(
    catalog.connection.id,
    `/${catalog.externalId}/products`,
    { fields: "retailer_id,retailer_product_group_id,id,url,availability", limit: 500 },
  )) {
    const rows = page.filter((i) => i.retailer_id);
    const ops = rows.map((i) => {
      const retailerId = i.retailer_id as string;
      const ids = parseShopifyIdsFromRetailerId(retailerId);
      const productId =
        (ids.variantId && byVariant.get(ids.variantId)) ||
        (ids.productId && byProduct.get(ids.productId)) ||
        (lastNumeric(i.retailer_product_group_id) && byProduct.get(lastNumeric(i.retailer_product_group_id) as string)) ||
        (handleFromUrl(i.url) && byHandle.get(handleFromUrl(i.url) as string)) ||
        null;
      if (productId) mapped++;
      else unmatched++;
      const data = {
        productId,
        variantExtId: ids.variantId ?? null,
        externalItemId: i.id,
        groupId: i.retailer_product_group_id ?? null,
      };
      return db.catalogItemMap.upsert({
        where: { catalogId_retailerId: { catalogId, retailerId } },
        create: { catalogId, retailerId, ...data },
        update: data,
      });
    });
    for (let k = 0; k < ops.length; k += 100) await db.$transaction(ops.slice(k, k + 100));
  }
  // Items no longer in the catalog.
  await db.catalogItemMap.deleteMany({ where: { catalogId, updatedAt: { lt: started } } });
  await db.catalog.update({ where: { id: catalogId }, data: { lastItemSyncAt: new Date() } });
  return { mapped, unmatched };
}
