/**
 * Merchant API (v1) product push: ensure an API data source, insert/delete productInputs, list products with status.
 * Prices are INR and must include GST (India shows tax-inclusive prices). Never logs tokens.
 */
import type {
  EnsureDataSourceResult, MerchantCtx, MerchantProductItem, MerchantPushProduct, MerchantPushResult,
} from "@/lib/studio/google-contract";
import { toMicros } from "@/lib/campaigns/money";
import { MerchantApiError, merchantCall, productInputId } from "./merchant";
import { guard } from "./studio/errors";

export const API_SOURCE_NAME = "AdPilot API feed";
const LANG = "en";
const FEED_LABEL = "IN";
const CONCURRENCY = 5;

/** offerId convention matches parseOfferId in merchant.ts: shopify_IN_{productId}_{variantId}. */
export const buildOfferId = (shopifyProductId: string, shopifyVariantId: string) =>
  `shopify_IN_${shopifyProductId.replace(/\D/g, "")}_${shopifyVariantId.replace(/\D/g, "")}`;

interface MinimalProduct { id: string; shopifyId: string; title: string; handle: string; vendor?: string | null; productType?: string | null; imageUrl?: string | null }
interface MinimalVariant { shopifyId: string; title?: string | null; price: number | string | { toString(): string }; compareAtPrice?: number | string | { toString(): string } | null; inventoryQty: number; sku?: string | null; barcode?: string | null }

/** Our Product + Variant -> push payload. storeDomain like "shop.example.in" (no scheme). */
export function toMerchantPushProduct(p: MinimalProduct, v: MinimalVariant, opts: { storeDomain: string; labels?: MerchantPushProduct["customLabels"] }): MerchantPushProduct {
  const price = Number(v.price.toString());
  const compare = v.compareAtPrice ? Number(v.compareAtPrice.toString()) : 0;
  const onSale = compare > price;
  const variantTitle = v.title && v.title !== "Default Title" ? ` - ${v.title}` : "";
  return {
    productId: p.id,
    offerId: buildOfferId(p.shopifyId, v.shopifyId),
    title: `${p.title}${variantTitle}`.slice(0, 150),
    description: `${p.title}${variantTitle}${p.productType ? ` (${p.productType})` : ""}`.slice(0, 5000),
    link: `https://${opts.storeDomain.replace(/^https?:\/\//, "").replace(/\/$/, "")}/products/${p.handle}`,
    imageLink: p.imageUrl ?? "",
    priceInr: onSale ? compare : price,
    salePriceInr: onSale ? price : undefined,
    availability: v.inventoryQty > 0 ? "in_stock" : "out_of_stock",
    condition: "new",
    brand: p.vendor ?? undefined,
    gtin: v.barcode && /^\d{8,14}$/.test(v.barcode) ? v.barcode : undefined,
    mpn: v.sku ?? undefined,
    customLabels: opts.labels,
  };
}

const AVAIL = { in_stock: "IN_STOCK", out_of_stock: "OUT_OF_STOCK", preorder: "PREORDER" } as const;
const COND = { new: "NEW", refurbished: "REFURBISHED", used: "USED" } as const;
const money = (inr: number) => ({ amountMicros: String(toMicros(inr)), currencyCode: "INR" });

/** Why a product cannot be pushed (empty = fine). */
export function pushProblem(p: MerchantPushProduct): string | null {
  if (!p.offerId) return "Missing item id.";
  if (!p.title.trim()) return "Missing title.";
  if (!/^https?:\/\//.test(p.link)) return "Missing product page link.";
  if (!/^https?:\/\//.test(p.imageLink)) return "Missing product image.";
  if (!(p.priceInr > 0)) return "Price must be above zero.";
  if (p.salePriceInr !== undefined && !(p.salePriceInr > 0 && p.salePriceInr < p.priceInr)) return "Sale price must be lower than the price.";
  return null;
}

export function buildProductInput(p: MerchantPushProduct): Record<string, unknown> {
  const attrs: Record<string, unknown> = {
    title: p.title.slice(0, 150), description: p.description.slice(0, 5000), link: p.link, imageLink: p.imageLink,
    availability: AVAIL[p.availability], condition: COND[p.condition ?? "new"], price: money(p.priceInr),
  };
  if (p.salePriceInr !== undefined) attrs.salePrice = money(p.salePriceInr);
  if (p.brand) attrs.brand = p.brand;
  if (p.gtin) attrs.gtins = [p.gtin];
  if (p.mpn) attrs.mpn = p.mpn;
  if (!p.gtin && !p.mpn) attrs.identifierExists = false;
  if (p.googleProductCategory) attrs.googleProductCategory = p.googleProductCategory;
  if (p.gender) attrs.gender = p.gender.toUpperCase();
  if (p.ageGroup) attrs.ageGroup = p.ageGroup.toUpperCase();
  for (const [slot, v] of Object.entries(p.customLabels ?? {})) if (v) attrs[`customLabel${slot.replace("custom_label_", "")}`] = v.slice(0, 100);
  return { offerId: p.offerId, contentLanguage: LANG, feedLabel: FEED_LABEL, productAttributes: attrs };
}

interface DataSourceRes { name?: string; displayName?: string; input?: string; primaryProductDataSource?: object }

export async function ensureApiDataSource(ctx: MerchantCtx): Promise<EnsureDataSourceResult> {
  return guard(async () => {
    const base = `datasources/v1/accounts/${ctx.merchantId}/dataSources`;
    let pageToken = "";
    for (let page = 0; page < 10; page++) {
      const list = await merchantCall<{ dataSources?: DataSourceRes[]; nextPageToken?: string }>(ctx.connectionId, "GET", `${base}?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
      const hit = (list.dataSources ?? []).find((d) => d.displayName === API_SOURCE_NAME && d.primaryProductDataSource && (!d.input || d.input === "API"));
      if (hit?.name) return { dataSourceName: hit.name, created: false, displayName: API_SOURCE_NAME };
      if (!list.nextPageToken) break;
      pageToken = list.nextPageToken;
    }
    const made = await merchantCall<DataSourceRes>(ctx.connectionId, "POST", base, {
      displayName: API_SOURCE_NAME, primaryProductDataSource: { feedLabel: FEED_LABEL, contentLanguage: LANG },
    });
    if (!made.name) throw new MerchantApiError(500, "Google did not return a data source name");
    return { dataSourceName: made.name, created: true, displayName: API_SOURCE_NAME };
  });
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

export async function pushProductsByIds(ctx: MerchantCtx, products: MerchantPushProduct[], opts: { mode: "UPSERT" | "DELETE" }): Promise<MerchantPushResult> {
  return guard(async () => {
    const ds = await ensureApiDataSource(ctx);
    const failed: MerchantPushResult["failed"] = [];
    let inserted = 0;
    const dsq = encodeURIComponent(ds.dataSourceName);
    await pool(products, CONCURRENCY, async (p) => {
      try {
        if (opts.mode === "DELETE") {
          try {
            await merchantCall(ctx.connectionId, "DELETE", `products/v1/accounts/${ctx.merchantId}/productInputs/${productInputId(LANG, FEED_LABEL, p.offerId)}?dataSource=${dsq}`);
          } catch (e) {
            if (!(e instanceof MerchantApiError && e.status === 404)) throw e; // already gone is fine
          }
        } else {
          const bad = pushProblem(p);
          if (bad) { failed.push({ offerId: p.offerId, message: bad }); return; }
          await merchantCall(ctx.connectionId, "POST", `products/v1/accounts/${ctx.merchantId}/productInputs:insert?dataSource=${dsq}`, buildProductInput(p));
        }
        inserted++;
      } catch (e) {
        // Auth, rate-limit and registration problems affect every item: stop and let the caller show them once.
        if (!(e instanceof MerchantApiError) || e.status === 403 || e.status === 401) throw e;
        failed.push({ offerId: p.offerId, message: e.message.slice(0, 300) });
      }
    });
    return { dataSourceName: ds.dataSourceName, inserted, failed, mode: opts.mode };
  });
}

interface MerchantProductRes {
  name?: string; offerId?: string;
  productAttributes?: { title?: string; availability?: string; price?: { amountMicros?: string } };
  productStatus?: {
    destinationStatuses?: { approvedCountries?: string[]; pendingCountries?: string[]; disapprovedCountries?: string[] }[];
    itemLevelIssues?: { code?: string; description?: string; detail?: string; severity?: string }[];
  };
}

export function mapProductStatus(p: MerchantProductRes): MerchantProductItem["status"] {
  const d = p.productStatus?.destinationStatuses ?? [];
  if (!d.length) return "UNKNOWN";
  if (d.some((x) => x.approvedCountries?.length)) return "APPROVED";
  if (d.some((x) => x.disapprovedCountries?.length)) return "DISAPPROVED";
  if (d.some((x) => x.pendingCountries?.length)) return "PENDING";
  return "UNKNOWN";
}

export async function listMerchantProducts(ctx: MerchantCtx, opts: { limit?: number; pageToken?: string } = {}): Promise<{ items: MerchantProductItem[]; next?: string }> {
  return guard(async () => {
    const q = `pageSize=${Math.min(Math.max(opts.limit ?? 50, 1), 250)}${opts.pageToken ? `&pageToken=${encodeURIComponent(opts.pageToken)}` : ""}`;
    const res = await merchantCall<{ products?: MerchantProductRes[]; nextPageToken?: string }>(ctx.connectionId, "GET", `products/v1/accounts/${ctx.merchantId}/products?${q}`);
    const items = (res.products ?? []).map((p): MerchantProductItem => ({
      offerId: p.offerId ?? "", name: p.name ?? "", title: p.productAttributes?.title, availability: p.productAttributes?.availability,
      priceInr: p.productAttributes?.price?.amountMicros ? Number(p.productAttributes.price.amountMicros) / 1e6 : undefined,
      status: mapProductStatus(p),
      issues: (p.productStatus?.itemLevelIssues ?? []).map((i) => ({
        code: i.code ?? "unknown", description: i.description ?? i.detail ?? "Google found a problem with this item.",
        severity: i.severity === "DISAPPROVED" ? "ERROR" : i.severity === "DEMOTED" ? "WARNING" : "INFO",
      })),
    }));
    return { items, next: res.nextPageToken || undefined };
  });
}
