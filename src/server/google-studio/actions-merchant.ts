"use server";
import type { Prisma } from "@prisma/client";
import { ensureApiDataSource, listMerchantProducts, pushProductsByIds, toMerchantPushProduct } from "@/connectors/google/studio";
import type { MerchantProductItem, MerchantPushProduct } from "@/lib/studio/google-contract";
import { logAudit } from "../audit";
import { db } from "../db";
import { loadOverrides } from "../productsets/push-overrides";
import { overrideMerchantProduct } from "@/lib/catalog-manager/overrides/push-integration";
import type { OverrideRow } from "@/lib/catalog-manager/overrides/apply";
import { demoMerchantItems } from "./demo-data";
import { friendly, NEED_EDITOR, resolveGoogle } from "./context";
import type { ActionResult, MappedItem, ProductRow, PushRunView } from "./types";

type Mode = "create" | "update" | "delete";

export async function merchantStatusAction(): Promise<ActionResult<{ connected: boolean; merchantId?: string; simulated: boolean; items: MerchantProductItem[]; approved: number; pending: number; disapproved: number; note?: string }>> {
  const g = await resolveGoogle();
  if (!g.state.connected) return { ok: false, error: "Connect your Google Ads account first." };
  if (!g.merchant) return { ok: true, connected: false, simulated: g.state.demo, items: [], approved: 0, pending: 0, disapproved: 0 };
  let items: MerchantProductItem[] = [];
  let note: string | undefined;
  if (g.state.demo) items = demoMerchantItems();
  else try { items = (await listMerchantProducts(g.merchant, { limit: 100 })).items; } catch (e) { note = friendly(e); }
  const count = (s: string) => items.filter((i) => i.status === s).length;
  return { ok: true, connected: true, merchantId: g.merchant.merchantId, simulated: g.state.demo, items, approved: count("APPROVED"), pending: count("PENDING"), disapproved: count("DISAPPROVED"), note };
}

/** One-time setup of the API data source that products are pushed into (needed before any push). */
export async function setupDataSourceAction(): Promise<ActionResult<{ message: string; simulated: boolean }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.merchant) return { ok: false, error: "Link a Merchant Center account to your Google Ads account first." };
  if (g.state.demo) return { ok: true, message: "Sample data source ready (simulated).", simulated: true };
  try {
    const r = await ensureApiDataSource(g.merchant);
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.merchant.data_source", entity: "Merchant", entityId: g.merchant.merchantId, after: { created: r.created } });
    return { ok: true, message: r.created ? "Created the AdPilot data source in Merchant Center." : "The AdPilot data source already exists.", simulated: false };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (/gcp|register/i.test(m)) return { ok: false, error: "Google needs your Merchant Center account registered once for API use. Open Merchant Center > Settings > API access, register, then try again." };
    return { ok: false, error: friendly(e) };
  }
}

export async function searchProductsAction(f: { q?: string; vendor?: string; productType?: string; inStockOnly?: boolean; ids?: string[] }): Promise<ProductRow[]> {
  const g = await resolveGoogle();
  const ids = (f.ids ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 500);
  const rows = await db.product.findMany({
    where: {
      store: { orgId: g.org.orgId }, status: "ACTIVE",
      ...(f.q ? { title: { contains: f.q.slice(0, 80), mode: "insensitive" as const } } : {}),
      ...(f.vendor ? { vendor: f.vendor } : {}), ...(f.productType ? { productType: f.productType } : {}),
      ...(f.inStockOnly ? { totalInventory: { gt: 0 } } : {}),
      ...(ids.length ? { OR: [{ id: { in: ids } }, { shopifyId: { in: ids } }, { variants: { some: { sku: { in: ids } } } }] } : {}),
    },
    include: { variants: { select: { sku: true }, take: 1 } }, orderBy: { units30d: "desc" }, take: 100,
  });
  return rows.map((p) => ({ id: p.id, title: p.title, vendor: p.vendor, productType: p.productType, price: Number(p.minPrice), inStock: p.totalInventory > 0, hasImage: !!p.imageUrl, sku: p.variants[0]?.sku ?? null }));
}

/** One Merchant item per variant, using the same shopify_IN_{product}_{variant} ids as the label-managed items (no duplicates). */
async function mapProducts(orgId: string, ids: string[], withOverrides = true): Promise<{ items: MappedItem[]; products: MerchantPushProduct[]; excluded: number }> {
  const rows = await db.product.findMany({ where: { id: { in: ids.slice(0, 500) }, store: { orgId } }, include: { store: { select: { shopDomain: true } }, variants: { select: { shopifyId: true, sku: true, title: true, price: true, compareAtPrice: true, inventoryQty: true, barcode: true } } } });
  const items: MappedItem[] = [];
  const products: MerchantPushProduct[] = [];
  let excluded = 0;
  // Catalog Manager overrides (title, price, image, labels...) are applied here, at push time only. Deletes never need them.
  const ovr = withOverrides && rows.length ? await loadOverrides(orgId, rows.map((r) => r.id)) : new Map<string, OverrideRow[]>();
  for (const p of rows) {
    for (const v of p.variants) {
      const base = toMerchantPushProduct(p, v, { storeDomain: p.store.shopDomain });
      const o = overrideMerchantProduct(base, ovr.get(p.id));
      if (o.excluded) { excluded++; continue; }
      const mp = o.item;
      const issues: string[] = [];
      if (!mp.imageLink) issues.push("Missing product image. Google rejects products without one.");
      if (!(mp.priceInr > 0) || !(Number(v.price) > 0 || o.applied.includes("PRICE_OVERRIDE"))) issues.push("Price is zero.");
      if (!mp.brand) issues.push("No brand set. Adding one helps approval.");
      items.push({ productId: p.id, offerId: mp.offerId, title: mp.title, priceInr: mp.salePriceInr ?? mp.priceInr, availability: mp.availability, link: mp.link, issues });
      products.push(mp); // no googleProductCategory: free-text product types are not Google taxonomy values
    }
  }
  return { items, products, excluded };
}

export async function previewPushAction(productIds: string[], mode: Mode): Promise<ActionResult<{ items: MappedItem[]; blocking: number }>> {
  const g = await resolveGoogle();
  if (!g.state.connected) return { ok: false, error: "Connect your Google Ads account first." };
  if (!productIds.length) return { ok: false, error: "Choose at least one product." };
  const { items, excluded } = await mapProducts(g.org.orgId, productIds, mode !== "delete");
  if (!items.length) return { ok: false, error: excluded ? "Every chosen product is set to be excluded from ads. Change that in Catalog Manager to send them." : "None of those products were found." };
  const blocking = mode === "delete" ? 0 : items.filter((i) => i.issues.some((s) => /image|zero/i.test(s))).length;
  return { ok: true, items, blocking };
}

const viewOf = (r: { id: string; status: string; productIds: unknown; result: unknown; simulated: boolean; createdAt: Date }): PushRunView => {
  const res = (r.result ?? {}) as { inserted?: number; failed?: PushRunView["failed"]; mode?: string };
  return { id: r.id, status: r.status, mode: res.mode ?? "create", total: Array.isArray(r.productIds) ? r.productIds.length : 0, inserted: res.inserted ?? 0, failed: res.failed ?? [], simulated: r.simulated, createdAt: r.createdAt.toISOString() };
};

/** Runs a push the user already previewed. Products with no image are skipped (and reported), never sent. */
export async function runPushAction(productIds: string[], mode: Mode, retryOfRunId?: string): Promise<ActionResult<{ run: PushRunView }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.merchant) return { ok: false, error: "Link a Merchant Center account to your Google Ads account first." };
  const { items, products, excluded } = await mapProducts(g.org.orgId, productIds, mode !== "delete");
  if (!items.length) return { ok: false, error: excluded ? "Every chosen product is set to be excluded from ads. Change that in Catalog Manager to send them." : "None of those products were found." };
  const skipped: { offerId: string; message: string }[] = [];
  const sendable = mode === "delete" ? products : products.filter((p) => { const ok = !!p.imageLink && p.priceInr > 0; if (!ok) skipped.push({ offerId: p.offerId, message: "Skipped: missing image or price." }); return ok; });
  const run = await db.productPushRun.create({ data: { orgId: g.org.orgId, platform: "GOOGLE", connectionId: g.merchant.connectionId, catalogId: g.merchant.merchantId, productIds: productIds as unknown as Prisma.InputJsonValue, status: "RUNNING", simulated: g.state.demo, createdByUserId: g.org.userId, handles: retryOfRunId ? { retryOf: retryOfRunId } : undefined } });
  let result: { inserted: number; failed: { offerId: string; message: string }[]; mode: Mode } = { inserted: 0, failed: [...skipped], mode };
  let status = "DONE";
  try {
    if (g.state.demo) {
      result.inserted = sendable.length;
    } else if (sendable.length) {
      const r = await pushProductsByIds(g.merchant, sendable, { mode: mode === "delete" ? "DELETE" : "UPSERT" });
      result = { inserted: r.inserted, failed: [...skipped, ...r.failed], mode };
    }
    if (result.failed.length && result.inserted === 0) status = "FAILED";
    else if (result.failed.length) status = "PARTIAL";
  } catch (e) {
    status = "FAILED";
    result = { inserted: 0, failed: [...skipped, { offerId: "all", message: friendly(e) }], mode };
  }
  const saved = await db.productPushRun.update({ where: { id: run.id }, data: { status, result: result as unknown as Prisma.InputJsonValue } });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.merchant.push", entity: "ProductPushRun", entityId: run.id, after: { mode, inserted: result.inserted, failed: result.failed.length, simulated: g.state.demo } });
  return { ok: true, run: viewOf(saved) };
}

/** Retry only the products that failed in an earlier run. */
export async function retryFailedAction(runId: string): Promise<ActionResult<{ run: PushRunView }>> {
  const g = await resolveGoogle();
  const prev = await db.productPushRun.findFirst({ where: { id: runId, orgId: g.org.orgId, platform: "GOOGLE" } });
  if (!prev) return { ok: false, error: "That run was not found." };
  const v = viewOf(prev);
  const failedOffers = new Set(v.failed.map((f) => f.offerId));
  const ids = Array.isArray(prev.productIds) ? (prev.productIds as string[]) : [];
  const { items } = await mapProducts(g.org.orgId, ids, v.mode !== "delete");
  const retry = [...new Set(items.filter((i) => failedOffers.has(i.offerId) || failedOffers.has("all")).map((i) => i.productId))];
  if (!retry.length) return { ok: false, error: "Nothing to retry." };
  return runPushAction(retry, v.mode as Mode, runId);
}

export async function listPushRunsAction(): Promise<PushRunView[]> {
  const g = await resolveGoogle();
  const rows = await db.productPushRun.findMany({ where: { orgId: g.org.orgId, platform: "GOOGLE" }, orderBy: { createdAt: "desc" }, take: 20 });
  return rows.map(viewOf);
}

export async function productFacetsAction(): Promise<{ vendors: string[]; types: string[] }> {
  const g = await resolveGoogle();
  const [v, t] = await Promise.all([
    db.product.findMany({ where: { store: { orgId: g.org.orgId }, vendor: { not: null } }, distinct: ["vendor"], select: { vendor: true }, take: 100 }),
    db.product.findMany({ where: { store: { orgId: g.org.orgId }, productType: { not: null } }, distinct: ["productType"], select: { productType: true }, take: 100 }),
  ]);
  return { vendors: v.map((x) => x.vendor!).filter(Boolean), types: t.map((x) => x.productType!).filter(Boolean) };
}
