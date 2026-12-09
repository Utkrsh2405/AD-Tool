"use server";

import type { Prisma, ProductPushRun } from "@prisma/client";
import { z } from "zod";
import * as meta from "@/connectors/meta/studio";
import type { CatalogDiagnostic } from "@/lib/studio/meta-contract";
import { logAudit } from "../audit";
import { db } from "./db";
import { attempt, fail, guard, ok } from "./context";
import { ensureDemoStudio } from "./demo-seed";
import { MAX_ITEMS_PER_RUN, digits, mapProducts, parseTokens, productDigitsFromRetailerId, type MapProduct } from "./push-map";
import { loadOverrides, loadImageConfig } from "../productsets/push-overrides";
import { overrideMetaItem, imageLimitationNote } from "@/lib/catalog-manager/overrides/push-integration";
import type { MappedItem } from "./push-map";
import type { CatalogView, ProductPickRow, PushPreviewItem, PushRunView, Res } from "./types";

const json = (v: unknown) => v as Prisma.InputJsonValue;
type RunResult = { mode: "CREATE" | "UPDATE" | "DELETE"; total: number; sent: number; failed: number; errors: { retailerId?: string; productId?: string; message: string }[] };

const productInclude = { store: { select: { shopDomain: true } }, variants: { select: { shopifyId: true, sku: true, price: true, compareAtPrice: true, inventoryQty: true }, take: 12 } } satisfies Prisma.ProductInclude;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;
const toMap = (p: ProductRow): MapProduct => ({
  id: p.id, shopifyId: p.shopifyId, title: p.title, handle: p.handle, productType: p.productType, vendor: p.vendor, imageUrl: p.imageUrl,
  minPrice: Number(p.minPrice), compareAtMax: p.compareAtMax ? Number(p.compareAtMax) : null, totalInventory: p.totalInventory, shopDomain: p.store.shopDomain,
  variants: p.variants.map((v) => ({ shopifyId: v.shopifyId, sku: v.sku, price: Number(v.price), compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null, inventoryQty: v.inventoryQty })),
});

function runView(r: ProductPushRun, catalogName: string | null): PushRunView {
  const res = (r.result ?? {}) as Partial<RunResult>;
  const ids = Array.isArray(r.productIds) ? r.productIds.length : 0;
  return {
    id: r.id, status: r.status, mode: res.mode ?? "CREATE", catalogName, total: res.total ?? ids, sent: res.sent ?? 0, failed: res.failed ?? 0,
    simulated: r.simulated, createdAt: r.createdAt.toISOString(), errors: (res.errors ?? []).slice(0, 200),
  };
}

export async function loadCatalogsAction(accountId: string | undefined): Promise<Res<{ catalogs: CatalogView[]; runs: PushRunView[] }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  if (g.acct.demo) await ensureDemoStudio(g.org, g.acct);
  const cats = await db.catalog.findMany({ where: { connectionId: g.acct.connectionId, platform: "META" }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] });
  const runs = await db.productPushRun.findMany({ where: { orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, status: { not: "PREVIEW" } }, orderBy: { createdAt: "desc" }, take: 15 });
  const nameOf = new Map(cats.map((c) => [c.id, c.name]));
  return ok({
    catalogs: cats.map((c) => ({ id: c.id, externalId: c.externalId, name: c.name, isPrimary: c.isPrimary, lastSyncAt: c.lastItemSyncAt?.toISOString() ?? null, simulated: g.acct.demo })),
    runs: runs.map((r) => runView(r, r.catalogId ? nameOf.get(r.catalogId) ?? null : null)),
  });
}

export async function diagnosticsAction(accountId: string | undefined, catalogDbId: string): Promise<Res<CatalogDiagnostic[]>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const cat = await db.catalog.findFirst({ where: { id: catalogDbId, connectionId: g.acct.connectionId, platform: "META" } });
  if (!cat) return fail("That catalog was not found.");
  if (!g.acct.demo) return attempt(() => meta.catalogDiagnostics(g.ctx, cat.externalId));
  const where = { store: { orgId: g.org.orgId }, status: "ACTIVE" };
  const [noImage, outOfStock, total] = await Promise.all([
    db.product.count({ where: { ...where, imageUrl: null } }),
    db.product.count({ where: { ...where, totalInventory: { lte: 0 } } }),
    db.product.count({ where }),
  ]);
  const out: CatalogDiagnostic[] = [];
  if (noImage) out.push({ severity: "ERROR", title: "Items without a picture", description: "Meta cannot show products that have no image.", affectedCount: noImage, howToFix: "Add a picture to these products in Shopify, then push them again." });
  out.push({ severity: "WARNING", title: "Some picture links are slow to open", description: "Meta could not open a few image links in time.", affectedCount: Math.max(2, Math.round(total * 0.03)), howToFix: "Re-upload the picture in Shopify or use a smaller file." });
  if (outOfStock) out.push({ severity: "INFO", title: "Sold out items", description: "These show as out of stock and will not be advertised.", affectedCount: outOfStock, howToFix: "Restock them in Shopify and they turn back on by themselves." });
  return ok(out);
}

export async function rejectedItemsAction(accountId: string | undefined, catalogDbId: string): Promise<Res<{ retailerId: string; name: string; reasons: string[] }[]>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const cat = await db.catalog.findFirst({ where: { id: catalogDbId, connectionId: g.acct.connectionId, platform: "META" } });
  if (!cat) return fail("That catalog was not found.");
  if (g.acct.demo) {
    const ps = await db.product.findMany({ where: { store: { orgId: g.org.orgId }, status: "ACTIVE", imageUrl: null }, include: productInclude, take: 20 });
    const rows = mapProducts(ps.map(toMap)).filter((m) => m.warnings.some((w) => /picture|Price/.test(w))).map((m) => ({ retailerId: m.item.retailerId, name: m.item.title, reasons: m.warnings.filter((w) => /picture|Price|Title/.test(w)) }));
    if (rows.length === 0) rows.push({ retailerId: "shopify_demo_2", name: "Sample item", reasons: ["Image link could not be opened"] });
    return ok(rows);
  }
  const r = await attempt(() => meta.listCatalogProducts(g.ctx, cat.externalId, { limit: 200 }));
  if (!r.ok) return fail(r.error);
  return ok(r.data.items.filter((i) => /reject|disapprov/i.test(i.reviewStatus ?? "") || (i.issues?.length ?? 0) > 0).map((i) => ({ retailerId: i.retailerId, name: i.name ?? i.retailerId, reasons: i.issues?.length ? i.issues : [i.reviewStatus ?? "Rejected"] })));
}

const pickSchema = z.object({
  q: z.string().max(80).optional(), collection: z.string().max(120).optional(), tag: z.string().max(80).optional(),
  minPrice: z.number().min(0).optional(), maxPrice: z.number().min(0).optional(), stock: z.enum(["any", "in", "out"]).default("any"), page: z.number().int().min(0).max(500).default(0),
});

export async function listProductsAction(accountId: string | undefined, input: z.input<typeof pickSchema>): Promise<Res<{ rows: ProductPickRow[]; total: number; pageSize: number }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const f = pickSchema.safeParse(input);
  if (!f.success) return fail("Those filters do not look right.");
  const pageSize = 25;
  const where: Prisma.ProductWhereInput = {
    store: { orgId: g.org.orgId }, status: "ACTIVE",
    ...(f.data.q ? { OR: [{ title: { contains: f.data.q, mode: "insensitive" } }, { variants: { some: { sku: { contains: f.data.q, mode: "insensitive" } } } }] } : {}),
    ...(f.data.collection ? { collections: { some: { collection: { title: f.data.collection } } } } : {}),
    ...(f.data.tag ? { tags: { has: f.data.tag } } : {}),
    ...(f.data.minPrice !== undefined || f.data.maxPrice !== undefined ? { minPrice: { ...(f.data.minPrice !== undefined ? { gte: f.data.minPrice } : {}), ...(f.data.maxPrice !== undefined ? { lte: f.data.maxPrice } : {}) } } : {}),
    ...(f.data.stock === "in" ? { totalInventory: { gt: 0 } } : f.data.stock === "out" ? { totalInventory: { lte: 0 } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.product.findMany({ where, orderBy: [{ units30d: "desc" }, { title: "asc" }], skip: f.data.page * pageSize, take: pageSize }),
    db.product.count({ where }),
  ]);
  return ok({ total, pageSize, rows: rows.map((p) => ({ id: p.id, title: p.title, priceInr: Number(p.minPrice), inStock: p.totalInventory > 0, imageUrl: p.imageUrl, tags: p.tags.slice(0, 4), type: p.productType })) });
}

const previewSchema = z.object({
  catalogDbId: z.string().min(1, "Choose a catalog."),
  mode: z.enum(["CREATE", "UPDATE", "DELETE"]),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("ids"), text: z.string().max(60_000) }),
    z.object({ kind: z.literal("products"), ids: z.array(z.string()).max(MAX_ITEMS_PER_RUN) }),
    z.object({ kind: z.literal("set"), setId: z.string().min(1) }),
  ]),
});

export async function previewPushAction(accountId: string | undefined, input: z.input<typeof previewSchema>): Promise<Res<{ runId: string; items: PushPreviewItem[]; total: number; warningCount: number; notFound: string[]; truncated: boolean; simulated: boolean; excludedCount: number; overriddenCount: number; imageNote: string | null }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const p = previewSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Please check the form.");
  if (p.data.mode === "DELETE" && g.org.role !== "ADMIN" && g.org.role !== "OWNER") return fail("Only an admin can remove items from a catalog.");
  const cat = await db.catalog.findFirst({ where: { id: p.data.catalogDbId, connectionId: g.acct.connectionId, platform: "META" } });
  if (!cat) return fail("That catalog was not found on this Meta account.");
  const orgWhere = { store: { orgId: g.org.orgId } };
  let products: ProductRow[] = [];
  let notFound: string[] = [];
  const s = p.data.source;
  if (s.kind === "ids") {
    const tokens = parseTokens(s.text);
    if (tokens.length === 0) return fail("Paste at least one product ID, SKU or handle.");
    const forms = tokens.flatMap((t) => [t, `gid://shopify/Product/${t}`, `gid://shopify/ProductVariant/${t}`]);
    const prodDigits = tokens.map((t) => /^shopify_(\d+)/.exec(t)?.[1]).filter((x): x is string => !!x).flatMap((d) => [d, `gid://shopify/Product/${d}`]);
    // Retailer ids (shopify_123_456) carry only the trailing digits, so also match ids that merely end in those digits (e.g. demo-p-40).
    const endDigits = [...new Set(tokens.map((t) => /^shopify_(\d+)/.exec(t)?.[1]).filter((x): x is string => !!x))];
    const found = await db.product.findMany({
      where: { ...orgWhere, OR: [{ shopifyId: { in: [...forms, ...prodDigits] } }, ...endDigits.map((d) => ({ shopifyId: { endsWith: d } })), { handle: { in: tokens } }, { variants: { some: { OR: [{ sku: { in: tokens } }, { shopifyId: { in: forms } }] } } }] },
      include: productInclude, take: MAX_ITEMS_PER_RUN,
    });
    const wanted = new Set(endDigits);
    // Drop products matched only by a loose digit suffix (e.g. "147" for "47").
    products = found.filter((pr) => forms.includes(pr.shopifyId) || prodDigits.includes(pr.shopifyId) || tokens.includes(pr.handle) || pr.variants.some((v) => (v.sku && tokens.includes(v.sku)) || forms.includes(v.shopifyId)) || wanted.has(digits(pr.shopifyId)));
    const known = new Set<string>();
    for (const pr of products) {
      known.add(pr.shopifyId); known.add(pr.handle); known.add(pr.shopifyId.replace(/\D/g, ""));
      for (const v of pr.variants) { if (v.sku) known.add(v.sku); known.add(v.shopifyId); known.add(v.shopifyId.replace(/\D/g, "")); }
    }
    notFound = tokens.filter((t) => !known.has(t) && !products.some((pr) => productDigitsFromRetailerId(t) === pr.shopifyId.replace(/\D/g, "")));
  } else if (s.kind === "products") {
    if (s.ids.length === 0) return fail("Pick at least one product.");
    products = await db.product.findMany({ where: { ...orgWhere, id: { in: s.ids } }, include: productInclude });
  } else {
    const set = await db.productSet.findFirst({ where: { id: s.setId, orgId: g.org.orgId, purpose: "SET" } });
    if (!set) return fail("That product set was not found.");
    products = await db.product.findMany({ where: { ...orgWhere, setMembers: { some: { productSetId: set.id } } }, include: productInclude, take: MAX_ITEMS_PER_RUN });
  }
  if (products.length === 0) return fail("None of those matched a product in your store.");
  const ov = await withOverrides(g.org.orgId, mapProducts(products.map(toMap)), p.data.mode);
  const mapped = ov.mapped;
  if (mapped.length === 0) return fail("Every matching product is set to be excluded from ads. Change that in Catalog Manager to send them.");
  const truncated = mapped.length > MAX_ITEMS_PER_RUN;
  const use = mapped.slice(0, MAX_ITEMS_PER_RUN);
  const usedProducts = [...new Set(use.map((m) => m.item.productId))];
  const run = await db.productPushRun.create({
    data: { orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, catalogId: cat.id, productIds: json(usedProducts), status: "PREVIEW", simulated: g.acct.demo, createdByUserId: g.org.userId, result: json({ mode: p.data.mode, total: use.length, sent: 0, failed: 0, errors: [] }) },
  });
  const items: PushPreviewItem[] = use.slice(0, 200).map((m) => ({ productId: m.item.productId, retailerId: m.item.retailerId, title: m.item.title, priceInr: m.item.salePrice ?? m.item.price, availability: m.item.availability, imageUrl: m.item.imageUrl, url: m.item.url, warnings: m.warnings }));
  return ok({ runId: run.id, items, total: use.length, warningCount: use.filter((m) => m.warnings.length > 0).length, notFound: notFound.slice(0, 50), truncated, simulated: g.acct.demo, excludedCount: ov.excluded, overriddenCount: ov.overridden, imageNote: ov.imageNote });
}

/** Applies Catalog Manager overrides to the mapped items (CREATE/UPDATE only: a DELETE never needs them). Excluded items are dropped, never deleted on Meta. */
async function withOverrides(orgId: string, mapped: MappedItem[], mode: "CREATE" | "UPDATE" | "DELETE"): Promise<{ mapped: MappedItem[]; excluded: number; overridden: number; imageNote: string | null }> {
  if (mode === "DELETE" || mapped.length === 0) return { mapped, excluded: 0, overridden: 0, imageNote: null };
  const byProduct = await loadOverrides(orgId, [...new Set(mapped.map((m) => m.item.productId))]);
  if (byProduct.size === 0) return { mapped, excluded: 0, overridden: 0, imageNote: null };
  let excluded = 0;
  let overridden = 0;
  let imageChanged = false;
  const out: MappedItem[] = [];
  for (const m of mapped) {
    const r = overrideMetaItem(m.item, byProduct.get(m.item.productId));
    if (r.excluded) { excluded++; continue; }
    if (r.applied.length) overridden++;
    if (r.applied.includes("IMAGE_URL")) imageChanged = true;
    out.push(r.applied.length ? { ...m, item: r.item } : m);
  }
  return { mapped: out, excluded, overridden, imageNote: imageLimitationNote(await loadImageConfig(orgId), imageChanged || overridden > 0) };
}

async function loadRun(orgId: string, connectionId: string, runId: string) {
  const run = await db.productPushRun.findFirst({ where: { id: runId, orgId, connectionId, platform: "META" } });
  if (!run) return null;
  const cat = run.catalogId ? await db.catalog.findUnique({ where: { id: run.catalogId } }) : null;
  return { run, cat };
}

export async function runPushAction(accountId: string | undefined, runId: string): Promise<Res<{ run: PushRunView }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const l = await loadRun(g.org.orgId, g.acct.connectionId, runId);
  if (!l || !l.cat) return fail("We could not find that push. Please preview it again.");
  const res = (l.run.result ?? {}) as RunResult;
  if (res.mode === "DELETE" && g.org.role !== "ADMIN" && g.org.role !== "OWNER") return fail("Only an admin can remove items from a catalog.");
  // Claim the run so a double click cannot send it twice.
  const claim = await db.productPushRun.updateMany({ where: { id: l.run.id, status: "PREVIEW" }, data: { status: "SENDING" } });
  if (claim.count === 0) return fail("This push was already sent. Preview again to send another.");
  const ids = (Array.isArray(l.run.productIds) ? l.run.productIds : []) as string[];
  const products = await db.product.findMany({ where: { id: { in: ids }, store: { orgId: g.org.orgId } }, include: productInclude });
  const mapped = (await withOverrides(g.org.orgId, mapProducts(products.map(toMap)), res.mode)).mapped.slice(0, MAX_ITEMS_PER_RUN);

  if (g.acct.demo) {
    const bad = mapped.filter((m) => m.warnings.some((w) => /picture|Price|Title/.test(w)));
    const errors = bad.map((m) => ({ retailerId: m.item.retailerId, productId: m.item.productId, message: m.warnings.find((w) => /picture/.test(w)) ? "Image link is missing" : m.warnings.find((w) => /Price/.test(w)) ? "Price is missing" : "Title is missing" }));
    const result: RunResult = { mode: res.mode, total: mapped.length, sent: mapped.length - errors.length, failed: errors.length, errors };
    const done = await db.productPushRun.update({ where: { id: l.run.id }, data: { status: "DONE", handles: json([`sim-${Date.now()}`]), result: json(result) } });
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.catalog.push", entity: "ProductPushRun", entityId: l.run.id, after: { catalog: l.cat.name, mode: res.mode, items: mapped.length, failed: errors.length, simulated: true } });
    return ok({ run: runView(done, l.cat.name) });
  }

  const r = await attempt(() => meta.pushItemsByIds(g.ctx, l.cat!.externalId, mapped.map((m) => m.item), { mode: res.mode }));
  if (!r.ok) {
    await db.productPushRun.update({ where: { id: l.run.id }, data: { status: "FAILED", result: json({ ...res, errors: [{ message: r.error }], failed: mapped.length }) } });
    return fail(r.error);
  }
  if (r.data.failed || r.data.itemsSent === 0 || r.data.handles.length === 0) {
    const msg = r.data.message || "Meta did not accept this push.";
    const failedRun = await db.productPushRun.update({ where: { id: l.run.id }, data: { status: "FAILED", handles: json(r.data.handles), result: json({ ...res, total: mapped.length, sent: r.data.itemsSent, failed: Math.max(0, mapped.length - r.data.itemsSent), errors: [{ message: msg }] }) } });
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.catalog.push.failed", entity: "ProductPushRun", entityId: l.run.id, after: { catalog: l.cat.name, mode: res.mode, items: mapped.length, sent: r.data.itemsSent, simulated: false } });
    return ok({ run: runView(failedRun, l.cat.name) });
  }
  const sending = await db.productPushRun.update({ where: { id: l.run.id }, data: { status: "SENDING", handles: json(r.data.handles), result: json({ ...res, total: mapped.length, sent: r.data.itemsSent }) } });
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.catalog.push", entity: "ProductPushRun", entityId: l.run.id, after: { catalog: l.cat.name, mode: res.mode, items: mapped.length, simulated: false } });
  return ok({ run: runView(sending, l.cat.name) });
}

export async function pollPushAction(accountId: string | undefined, runId: string): Promise<Res<{ run: PushRunView }>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const l = await loadRun(g.org.orgId, g.acct.connectionId, runId);
  if (!l) return fail("We could not find that push.");
  if (l.run.status !== "SENDING" || l.run.simulated || !l.cat) return ok({ run: runView(l.run, l.cat?.name ?? null) });
  const handles = (Array.isArray(l.run.handles) ? l.run.handles : []) as string[];
  if (handles.length === 0) {
    const dead = await db.productPushRun.update({ where: { id: l.run.id }, data: { status: "FAILED", result: json({ ...(l.run.result as object ?? {}), errors: [{ message: "Meta gave us nothing to check. Please send again." }] }) } });
    return ok({ run: runView(dead, l.cat.name) });
  }
  const st = await attempt(() => meta.pollBatchStatus(g.ctx, l.cat!.externalId, handles));
  if (!st.ok) return fail(st.error);
  const res = (l.run.result ?? {}) as RunResult;
  const allDone = st.data.length > 0 && st.data.every((h) => h.status === "FINISHED" || h.status === "FAILED");
  const errors = st.data.flatMap((h) => h.errorSamples ?? []);
  const failed = st.data.reduce((a, h) => a + (h.errors ?? 0), 0);
  const processed = st.data.reduce((a, h) => a + (h.processed ?? 0), 0);
  const status = !allDone ? "SENDING" : st.data.every((h) => h.status === "FAILED") ? "FAILED" : "DONE";
  const upd = await db.productPushRun.update({ where: { id: l.run.id }, data: { status, result: json({ ...res, sent: Math.max(0, (processed || res.sent) - failed), failed, errors }) } });
  return ok({ run: runView(upd, l.cat.name) });
}

/** Builds a new preview run from the items that failed last time. */
export async function retryFailedAction(accountId: string | undefined, runId: string): Promise<Res<{ runId: string; count: number }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const l = await loadRun(g.org.orgId, g.acct.connectionId, runId);
  if (!l || !l.cat) return fail("We could not find that push.");
  const res = (l.run.result ?? {}) as RunResult;
  const failedIds = new Set<string>();
  for (const e of res.errors ?? []) {
    if (e.productId) failedIds.add(e.productId);
    else if (e.retailerId) {
      const d = productDigitsFromRetailerId(e.retailerId);
      if (d) {
        const pr = await db.product.findFirst({ where: { store: { orgId: g.org.orgId }, shopifyId: { endsWith: d } }, select: { id: true } });
        if (pr) failedIds.add(pr.id);
      }
    }
  }
  if (failedIds.size === 0) return fail("There are no failed items we can retry.");
  const run = await db.productPushRun.create({
    data: { orgId: g.org.orgId, platform: "META", connectionId: g.acct.connectionId, catalogId: l.cat.id, productIds: json([...failedIds]), status: "PREVIEW", simulated: g.acct.demo, createdByUserId: g.org.userId, result: json({ mode: res.mode === "DELETE" ? "UPDATE" : res.mode, total: failedIds.size, sent: 0, failed: 0, errors: [] }) },
  });
  return ok({ runId: run.id, count: failedIds.size });
}
