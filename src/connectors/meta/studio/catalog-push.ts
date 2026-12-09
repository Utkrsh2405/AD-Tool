import { metaGet, metaPost } from "../client";
import { toFriendly } from "./errors";
import { chunk } from "./hash";
import type * as C from "@/lib/studio/meta-contract";

/** Meta allows up to 5,000 per call; we stay below 3,000 for safety. */
export const ITEMS_PER_BATCH = 2500;

/**
 * Retailer id convention (matches parseShopifyIdsFromRetailerId and the Shopify Facebook channel):
 * "shopify_IN_<productId>_<variantId>" so Pixel content_ids line up with catalog items.
 */
export function buildRetailerId(shopifyProductId: string, shopifyVariantId?: string, country = "IN"): string {
  const num = (s: string) => s.replace(/^gid:\/\/shopify\/\w+\//, "");
  return ["shopify", country, num(shopifyProductId), shopifyVariantId ? num(shopifyVariantId) : undefined].filter(Boolean).join("_");
}

export const metaPrice = (inr: number) => `${inr.toFixed(2)} INR`;
const label = (p: C.CatalogPushProduct) => p.retailerId || p.productId;

/** Returns null when valid, else the plain-English reason. */
export function itemProblem(p: C.CatalogPushProduct): string | null {
  if (!p.retailerId) return "missing product ID";
  if (!p.title?.trim()) return "missing title";
  if (!(p.price > 0)) return "price must be above 0";
  if (p.salePrice !== undefined && !(p.salePrice > 0 && p.salePrice < p.price)) return "sale price must be lower than the normal price";
  if (!/^https?:\/\//.test(p.url ?? "")) return "missing product link";
  if (!/^https?:\/\//.test(p.imageUrl ?? "")) return "missing image";
  return null;
}

export function toMetaItem(p: C.CatalogPushProduct): Record<string, string> {
  const d: Record<string, string> = {
    id: p.retailerId,
    title: p.title.slice(0, 200),
    description: (p.description || p.title).slice(0, 9999),
    availability: p.availability,
    condition: p.condition ?? "new",
    price: metaPrice(p.price),
    link: p.url,
    image_link: p.imageUrl,
  };
  if (p.salePrice !== undefined) d.sale_price = metaPrice(p.salePrice);
  if (p.brand) d.brand = p.brand;
  if (p.category) d.product_type = p.category;
  if (p.gender) d.gender = p.gender;
  if (p.ageGroup) d.age_group = p.ageGroup;
  if (p.googleCategory) d.google_product_category = p.googleCategory.slice(0, 250);
  for (const [k, v] of Object.entries(p.customLabels ?? {})) if (v) d[k] = v.slice(0, 100);
  return d;
}

export function buildItemsBatchRequests(products: C.CatalogPushProduct[], mode: C.PushItemsOptions["mode"]) {
  const reqs = products.map((p) => ({ method: mode, data: mode === "DELETE" ? { id: p.retailerId } : toMetaItem(p) }));
  return chunk(reqs, ITEMS_PER_BATCH);
}

export const pushItemsByIds: C.MetaStudioApi["pushItemsByIds"] = async (ctx, catalogId, products, opts) => {
  const seen = new Set<string>();
  const good: C.CatalogPushProduct[] = [];
  const skipped: string[] = [];
  for (const p of products) {
    const problem = opts.mode === "DELETE" ? (p.retailerId ? null : "missing product ID") : itemProblem(p);
    if (problem || seen.has(p.retailerId)) {
      skipped.push(`${label(p)}: ${problem ?? "duplicate"}`);
      continue;
    }
    seen.add(p.retailerId);
    good.push(p);
  }
  const skippedMsg = skipped.length ? ` ${skipped.length} skipped (${skipped.slice(0, 5).join("; ")}${skipped.length > 5 ? "; ..." : ""}).` : "";
  if (!good.length) return { handles: [], itemsSent: 0, message: `Nothing to send.${skippedMsg}` };
  const handles: string[] = [];
  let sent = 0;
  try {
    for (const batch of buildItemsBatchRequests(good, opts.mode)) {
      const r = await metaPost<{ handles?: string[]; handle?: string }>(ctx.connectionId, `/${catalogId}/items_batch`, {
        item_type: "PRODUCT_ITEM",
        requests: JSON.stringify(batch),
        // CREATE and UPDATE are upserts so a retry never fails on "already exists" / "not found".
        ...(opts.mode !== "DELETE" && opts.allowUpsert !== false ? { allow_upsert: true } : {}),
      });
      handles.push(...(r.handles ?? (r.handle ? [r.handle] : [])));
      sent += batch.length;
    }
  } catch (e) {
    const f = toFriendly(e);
    return { handles, itemsSent: sent, failed: true, message: `${f.message}${sent ? ` ${sent} items were already sent.` : ""}${skippedMsg}` };
  }
  return { handles, itemsSent: sent, message: `Sent ${sent} products to Meta. Meta checks them in the background.${skippedMsg}` };
};

interface RawStatus {
  handle?: string;
  status?: string;
  ids_of_invalid_requests?: string[];
  errors_total_count?: number;
  errors?: { line?: number; id?: string; message?: string }[];
  warnings_total_count?: number;
}
export function mapHandleStatus(handle: string, r: RawStatus | undefined): C.BatchHandleStatus {
  if (!r) return { handle, status: "UNKNOWN" };
  const s = (r.status ?? "").toLowerCase();
  const status = s === "finished" ? "FINISHED" : s === "failed" || s === "error" ? "FAILED" : s ? "IN_PROGRESS" : "UNKNOWN";
  const errors = r.errors_total_count ?? r.errors?.length ?? 0;
  return {
    handle,
    status,
    errors,
    errorSamples: (r.errors ?? []).slice(0, 20).map((e) => ({ retailerId: e.id, message: e.message ?? "Meta rejected this item." })),
  };
}

export const pollBatchStatus: C.MetaStudioApi["pollBatchStatus"] = async (ctx, catalogId, handles) => {
  const out: C.BatchHandleStatus[] = [];
  for (const handle of handles) {
    try {
      const r = await metaGet<{ data?: RawStatus[] }>(ctx.connectionId, `/${catalogId}/check_batch_request_status`, { handle, load_ids_of_invalid_requests: true });
      out.push(mapHandleStatus(handle, r.data?.[0]));
    } catch {
      out.push({ handle, status: "UNKNOWN" });
    }
  }
  return out;
};

export const listCatalogProducts: C.MetaStudioApi["listCatalogProducts"] = async (ctx, catalogId, opts) => {
  try {
    const r = await metaGet<{
      data?: { id: string; retailer_id?: string; name?: string; availability?: string; price?: string; image_url?: string; review_status?: string; errors?: { message?: string }[] }[];
      paging?: { cursors?: { after?: string }; next?: string };
    }>(ctx.connectionId, `/${catalogId}/products`, {
      fields: "id,retailer_id,name,availability,price,image_url,review_status,errors",
      limit: opts?.limit ?? 50,
      after: opts?.after,
      filter: opts?.q ? JSON.stringify({ name: { i_contains: opts.q } }) : undefined,
    });
    return {
      items: (r.data ?? []).map((i) => ({
        retailerId: i.retailer_id ?? "",
        id: i.id,
        name: i.name,
        availability: i.availability,
        price: i.price,
        imageUrl: i.image_url,
        reviewStatus: i.review_status,
        issues: i.errors?.map((e) => e.message ?? "Issue").filter(Boolean),
      })),
      next: r.paging?.next ? r.paging.cursors?.after : undefined,
    };
  } catch (e) {
    throw toFriendly(e);
  }
};

export const createOrUpdateProductSet: C.MetaStudioApi["createOrUpdateProductSet"] = async (ctx, catalogId, input) => {
  try {
    const filter = JSON.stringify(input.filter);
    let id = input.productSetExternalId;
    if (!id) {
      const sets = await metaGet<{ data?: { id: string; name: string }[] }>(ctx.connectionId, `/${catalogId}/product_sets`, { fields: "id,name", limit: 200 });
      id = sets.data?.find((s) => s.name === input.name)?.id;
    }
    if (id) await metaPost(ctx.connectionId, `/${id}`, { name: input.name, filter });
    else id = (await metaPost<{ id: string }>(ctx.connectionId, `/${catalogId}/product_sets`, { name: input.name, filter })).id;
    const info = await metaGet<{ product_count?: number }>(ctx.connectionId, `/${id}`, { fields: "product_count" }).catch((): { product_count?: number } => ({}));
    return { externalId: id, name: input.name, productCount: info.product_count };
  } catch (e) {
    throw toFriendly(e);
  }
};

export function mapDiagnostic(d: Record<string, unknown>): C.CatalogDiagnostic {
  const sev = String(d.severity ?? "").toUpperCase();
  const type = String(d.type ?? d.title ?? "Catalog issue").replace(/_/g, " ").toLowerCase();
  const count = Number(d.number_of_affected_items ?? d.number_of_affected_entities ?? d.affected_count ?? 0) || 0;
  return {
    severity: sev === "MUST_FIX" || sev === "ERROR" ? "ERROR" : sev === "WARNING" || sev === "OPPORTUNITY" ? "WARNING" : "INFO",
    title: type.charAt(0).toUpperCase() + type.slice(1),
    description: String(d.description ?? d.message ?? "Meta found a problem with some products."),
    affectedCount: count,
    howToFix: String(d.how_to_fix ?? d.solution ?? "Open the affected products in Commerce Manager, fix the highlighted field, then push again."),
  };
}
export const catalogDiagnostics: C.MetaStudioApi["catalogDiagnostics"] = async (ctx, catalogId) => {
  try {
    const r = await metaGet<{ data?: Record<string, unknown>[] }>(ctx.connectionId, `/${catalogId}/diagnostics`, {});
    return (r.data ?? []).map(mapDiagnostic).sort((a, b) => b.affectedCount - a.affectedCount);
  } catch (e) {
    throw toFriendly(e);
  }
};
