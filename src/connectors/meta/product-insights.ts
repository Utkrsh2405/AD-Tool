/**
 * Meta product-level insights.
 *
 * API: GET /act_{id}/insights?level=ad&breakdowns=product_id&time_increment=1&fields=spend,impressions,clicks,actions,action_values
 * `product_id` is a documented Insights breakdown for catalog (dynamic product) ads. NOTE: not verified against
 * developers.facebook.com from this environment (no web access in this workflow): confirm before relying on it live.
 * The breakdown returns the catalog item identifier; we match it against CatalogItemMap.externalItemId first, then
 * retailerId, then the Shopify ids parsed from the retailer_id (parseShopifyIdsFromRetailerId).
 * Spend from non-catalog ads (no product_id) is allocated with src/lib/product/allocation.ts and flagged isEstimated.
 */
import { db } from "@/server/db";
import { metaPaginate } from "./client";
import { parseShopifyIdsFromRetailerId } from "./catalog";
import { allocateSpend, unattributedSpend } from "@/lib/product/allocation";
import type { ProductInsightInput } from "@/server/analytics/product-insights";

interface Raw {
  product_id?: string;
  date_start: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
  action_values?: { action_type: string; value: string }[];
}
const FIELDS = "spend,impressions,clicks,actions,action_values";
const num = (x?: string) => Number(x) || 0;
const sumAction = (a: Raw["actions"], ...types: string[]) => {
  for (const t of types) {
    const hit = a?.find((x) => x.action_type === t);
    if (hit) return num(hit.value);
  }
  return 0;
};

/** Pure: resolves a Meta product_id to our Product.id using the maps built from CatalogItemMap + Product.shopifyId. */
export function resolveProductId(
  metaProductId: string,
  byItem: Map<string, string>,
  byRetailer: Map<string, string>,
  byShopifyId: Map<string, string>,
): string | null {
  const hit = byItem.get(metaProductId) ?? byRetailer.get(metaProductId);
  if (hit) return hit;
  const parsed = parseShopifyIdsFromRetailerId(metaProductId);
  return parsed.productId ? (byShopifyId.get(parsed.productId) ?? null) : null;
}

export async function fetchMetaProductInsights(
  adAccount: { id: string; orgId: string; connectionId: string; externalId: string },
  since: string,
  until: string,
): Promise<{ rows: ProductInsightInput[]; unmatched: number; allocatedSpend: number }> {
  const [items, products, orders] = await Promise.all([
    db.catalogItemMap.findMany({ where: { catalog: { connectionId: adAccount.connectionId, platform: "META" }, productId: { not: null } }, select: { productId: true, retailerId: true, externalItemId: true } }),
    db.product.findMany({ where: { store: { orgId: adAccount.orgId } }, select: { id: true, shopifyId: true } }),
    db.orderLineItem.findMany({
      where: { productId: { not: null }, order: { store: { orgId: adAccount.orgId }, orderDateIst: { gte: new Date(`${since}T00:00:00.000Z`), lte: new Date(`${until}T00:00:00.000Z`) } } },
      select: { productId: true, quantity: true, price: true, order: { select: { orderDateIst: true } } },
    }),
  ]);
  const byItem = new Map(items.filter((i) => i.externalItemId).map((i) => [i.externalItemId as string, i.productId as string]));
  const byRetailer = new Map(items.map((i) => [i.retailerId, i.productId as string]));
  const byShopifyId = new Map(products.map((p) => [p.shopifyId, p.id]));

  const agg = new Map<string, ProductInsightInput>();
  const attributedByDay = new Map<string, number>();
  let unmatched = 0;
  for await (const batch of metaPaginate<Raw>(adAccount.connectionId, `/${adAccount.externalId}/insights`, {
    level: "ad", breakdowns: "product_id", time_increment: 1, time_range: JSON.stringify({ since, until }), fields: FIELDS, limit: 500,
  })) {
    for (const r of batch) {
      const pid = r.product_id ? resolveProductId(r.product_id, byItem, byRetailer, byShopifyId) : null;
      if (!pid) { unmatched += 1; continue; }
      const k = `${pid}|${r.date_start}`;
      const x = agg.get(k) ?? { orgId: adAccount.orgId, platform: "META" as const, productId: pid, externalProductId: r.product_id ?? null, day: r.date_start, spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, isEstimated: false };
      x.spend += num(r.spend); x.impressions = (x.impressions ?? 0) + num(r.impressions); x.clicks = (x.clicks ?? 0) + num(r.clicks);
      x.purchases = (x.purchases ?? 0) + sumAction(r.actions, "omni_purchase", "purchase");
      x.purchaseValue = (x.purchaseValue ?? 0) + sumAction(r.action_values, "omni_purchase", "purchase");
      agg.set(k, x);
      attributedByDay.set(r.date_start, (attributedByDay.get(r.date_start) ?? 0) + num(r.spend));
    }
  }

  // Account-level daily spend, to find what the product breakdown did not explain.
  const rows = [...agg.values()];
  let allocatedSpend = 0;
  const revByDay = new Map<string, Record<string, number>>();
  for (const l of orders) {
    const day = l.order.orderDateIst.toISOString().slice(0, 10);
    const m = revByDay.get(day) ?? {};
    m[l.productId as string] = (m[l.productId as string] ?? 0) + l.quantity * Number(l.price);
    revByDay.set(day, m);
  }
  for await (const batch of metaPaginate<Raw>(adAccount.connectionId, `/${adAccount.externalId}/insights`, {
    level: "account", time_increment: 1, time_range: JSON.stringify({ since, until }), fields: "spend", limit: 500,
  })) {
    for (const r of batch) {
      const extra = unattributedSpend(num(r.spend), attributedByDay.get(r.date_start) ?? 0);
      const shares = allocateSpend(extra, revByDay.get(r.date_start) ?? {});
      for (const [pid, amt] of Object.entries(shares)) {
        const k = `${pid}|${r.date_start}`;
        const x = agg.get(k);
        if (x) { x.spend += amt; x.isEstimated = true; }
        else rows.push((agg.set(k, { orgId: adAccount.orgId, platform: "META", productId: pid, day: r.date_start, spend: amt, isEstimated: true }), agg.get(k)!));
        allocatedSpend += amt;
      }
    }
  }
  return { rows, unmatched, allocatedSpend: Math.round(allocatedSpend * 100) / 100 };
}
