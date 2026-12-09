/**
 * Product-insights sync. Meta: product_id breakdown + documented allocation. Google: derived from the
 * shopping_performance_view rows already stored in InsightDaily (productExtId = offer id / SKU).
 */
import { db } from "@/server/db";
import { orgHasDemoData, skipIfDemoSync } from "@/server/demo/guard";
import { fetchMetaProductInsights } from "@/connectors/meta/product-insights";
import { parseShopifyIdsFromRetailerId } from "@/connectors/meta/catalog";
import { upsertProductInsights, type ProductInsightInput } from "@/server/analytics/product-insights";

const dayStr = (d: Date) => d.toISOString().slice(0, 10);

/** Google: maps InsightDaily.productExtId to a Product via Variant.sku, CatalogItemMap.retailerId, then parsed Shopify ids. */
export async function deriveGoogleProductInsights(orgId: string, since: string, until: string): Promise<{ written: number; unmatched: number }> {
  const [facts, variants, items, products] = await Promise.all([
    db.insightDaily.findMany({
      where: { orgId, platform: "GOOGLE", productExtId: { not: null }, date: { gte: new Date(`${since}T00:00:00.000Z`), lte: new Date(`${until}T00:00:00.000Z`) } },
      select: { productExtId: true, date: true, spend: true, impressions: true, clicks: true, purchases: true, purchaseValue: true },
    }),
    db.variant.findMany({ where: { sku: { not: null }, product: { store: { orgId } } }, select: { sku: true, productId: true } }),
    db.catalogItemMap.findMany({ where: { catalog: { connection: { orgId }, platform: "GOOGLE" }, productId: { not: null } }, select: { retailerId: true, productId: true } }),
    db.product.findMany({ where: { store: { orgId } }, select: { id: true, shopifyId: true } }),
  ]);
  const bySku = new Map(variants.map((v) => [v.sku as string, v.productId]));
  const byRetailer = new Map(items.map((i) => [i.retailerId, i.productId as string]));
  const byShopify = new Map(products.map((p) => [p.shopifyId, p.id]));
  const agg = new Map<string, ProductInsightInput>();
  let unmatched = 0;
  for (const f of facts) {
    const ext = f.productExtId as string;
    const pid = bySku.get(ext) ?? byRetailer.get(ext) ?? byShopify.get(parseShopifyIdsFromRetailerId(ext).productId ?? "");
    if (!pid) {
      unmatched += 1;
      continue;
    }
    const day = dayStr(f.date);
    const k = `${pid}|${day}`;
    const x = agg.get(k) ?? { orgId, platform: "GOOGLE" as const, productId: pid, externalProductId: ext, day, spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, isEstimated: false };
    x.spend += Number(f.spend);
    x.impressions = (x.impressions ?? 0) + Number(f.impressions);
    x.clicks = (x.clicks ?? 0) + Number(f.clicks);
    x.purchases = (x.purchases ?? 0) + Number(f.purchases);
    x.purchaseValue = (x.purchaseValue ?? 0) + Number(f.purchaseValue);
    agg.set(k, x);
  }
  const { written } = await upsertProductInsights([...agg.values()], { orgId, platform: "GOOGLE", since, until });
  return { written, unmatched };
}

export async function syncProductInsightsForOrg(orgId: string, days = 30): Promise<{ meta: number; google: number; unmatched: number; allocatedSpend: number }> {
  const until = dayStr(new Date());
  const since = dayStr(new Date(Date.now() - (days - 1) * 86_400_000));
  const out = { meta: 0, google: 0, unmatched: 0, allocatedSpend: 0 };
  const accounts = await db.adAccount.findMany({ where: { orgId, platform: "META", isEnabled: true }, select: { id: true, orgId: true, connectionId: true, externalId: true } });
  // Rows of all accounts are merged per product/day, then written once with a window replace, so one account never deletes another's rows.
  const merged = new Map<string, ProductInsightInput>();
  let fetched = false;
  for (const a of accounts) {
    if (await skipIfDemoSync(a.connectionId)) continue; // demo data comes from generators-product.ts
    const r = await fetchMetaProductInsights(a, since, until);
    fetched = true;
    for (const row of r.rows) {
      const k = `${row.productId}|${row.day}`;
      const x = merged.get(k);
      if (!x) { merged.set(k, { ...row }); continue; }
      x.spend += row.spend; x.impressions = (x.impressions ?? 0) + (row.impressions ?? 0); x.clicks = (x.clicks ?? 0) + (row.clicks ?? 0);
      x.purchases = (x.purchases ?? 0) + (row.purchases ?? 0); x.purchaseValue = (x.purchaseValue ?? 0) + (row.purchaseValue ?? 0);
      x.isEstimated = !!x.isEstimated || !!row.isEstimated;
    }
    out.unmatched += r.unmatched;
    out.allocatedSpend += r.allocatedSpend;
  }
  if (fetched) out.meta = (await upsertProductInsights([...merged.values()], { orgId, platform: "META", since, until })).written;
  if (await orgHasDemoData(orgId)) return out; // never overwrite generated demo rows with derived ones
  const g = await deriveGoogleProductInsights(orgId, since, until);
  out.google = g.written;
  out.unmatched += g.unmatched;
  return out;
}
