import { db } from "@/server/db";
import type { ProductFacts } from "@/lib/productsets";

const BATCH = 1000;

/** Collapse text so title+handle compare case-insensitively. */
const lc = (s: string) => s.trim().toLowerCase();

/**
 * Load facts for products across ALL stores of the org (or one store when
 * opts.storeId is given). Every query is scoped by Store.orgId.
 */
export async function loadFacts(
  orgId: string,
  productIds?: string[],
  opts: { storeId?: string | null } = {},
): Promise<ProductFacts[]> {
  const out: ProductFacts[] = [];
  const where = {
    store: { orgId, ...(opts.storeId ? { id: opts.storeId } : {}) },
    ...(productIds ? { id: { in: productIds } } : {}),
  };
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.product.findMany({
      where,
      orderBy: { id: "asc" },
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: {
        id: true, title: true, productType: true, vendor: true, tags: true, status: true, imageUrl: true,
        minPrice: true, maxPrice: true, compareAtMax: true, totalInventory: true, inStockVariantPct: true,
        units7d: true, units30d: true,
        variants: { select: { sku: true, inventoryQty: true, price: true, compareAtPrice: true } },
        collections: { select: { collection: { select: { title: true, handle: true } } } },
      },
    });
    if (rows.length === 0) break;
    for (const p of rows) {
      const inStockVariants = p.variants.filter((v) => v.inventoryQty > 0).length;
      const fallbackPct = p.variants.length ? (inStockVariants / p.variants.length) * 100 : 0;
      const denorm = Number(p.inStockVariantPct);
      // The denormalised column defaults to 0; trust it unless it is 0 while variants say otherwise.
      const inStockPct = denorm > 0 ? denorm : fallbackPct;
      let discount = 0;
      for (const v of p.variants) {
        const c = v.compareAtPrice == null ? 0 : Number(v.compareAtPrice);
        const pr = Number(v.price);
        if (c > pr && c > 0) discount = Math.max(discount, ((c - pr) / c) * 100);
      }
      out.push({
        discountPct: discount,
        id: p.id,
        title: p.title,
        productType: p.productType,
        vendor: p.vendor,
        tags: p.tags,
        collections: p.collections.flatMap((pc) => [lc(pc.collection.title), lc(pc.collection.handle)]),
        status: p.status,
        minPrice: Number(p.minPrice),
        maxPrice: Number(p.maxPrice),
        compareAtMax: p.compareAtMax == null ? null : Number(p.compareAtMax),
        inStockPct,
        totalInventory: p.totalInventory,
        units7d: p.units7d,
        units30d: p.units30d,
        skus: p.variants.map((v) => v.sku).filter((s): s is string => !!s),
        hasImage: !!p.imageUrl,
      });
    }
    cursor = rows[rows.length - 1].id;
    if (rows.length < BATCH) break;
  }
  return out;
}

/** Image URLs for preview thumbnails (org-scoped). */
export async function loadImages(orgId: string, ids: string[]): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const rows = await db.product.findMany({
    where: { id: { in: ids }, store: { orgId } },
    select: { id: true, imageUrl: true },
  });
  return new Map(rows.map((r) => [r.id, r.imageUrl]));
}
