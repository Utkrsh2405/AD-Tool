"use server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { applyTransform, type Transform } from "@/lib/catalog-manager/overrides/apply";
import { FIELD_LABEL, OVERRIDE_FIELDS, isOverrideField, parseOverrideValue, type OverrideField } from "@/lib/catalog-manager/overrides/fields";
import { listProducts, parseProductQuery } from "./query";
import type { ProductRow } from "./types";

type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const MAX_BULK = 500;
const NO_PERMISSION = "You do not have permission to edit products.";

async function marketer() {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, "MARKETER") ? ctx : null;
}

/** Product ids that belong to this org (never trust ids from the browser). */
async function ownedProducts(orgId: string, ids: string[]) {
  return db.product.findMany({ where: { id: { in: ids }, store: { orgId } }, select: { id: true, title: true, minPrice: true, totalInventory: true, variants: { select: { price: true } } } });
}

const single = z.object({ productId: z.string().min(1).max(40), field: z.string().max(40), value: z.unknown() });

/** Saves one override. It is applied when the product is pushed to Meta or Google. Shopify is never changed. */
export async function saveOverride(input: unknown): Promise<Result> {
  const ctx = await marketer();
  if (!ctx) return { ok: false, error: NO_PERMISSION };
  const p = single.safeParse(input);
  if (!p.success || !isOverrideField(p.data.field)) return { ok: false, error: "That edit is not valid." };
  const field = p.data.field;
  const v = parseOverrideValue(field, p.data.value);
  if (!v.ok) return { ok: false, error: v.error };
  const [prod] = await ownedProducts(ctx.orgId, [p.data.productId]);
  if (!prod) return { ok: false, error: "We could not find that product." };
  const before = await db.productOverride.findUnique({ where: { orgId_productId_field: { orgId: ctx.orgId, productId: prod.id, field } }, select: { value: true } });
  await db.productOverride.upsert({
    where: { orgId_productId_field: { orgId: ctx.orgId, productId: prod.id, field } },
    create: { orgId: ctx.orgId, productId: prod.id, field, value: v.value as Prisma.InputJsonValue, source: "MANUAL", createdByUserId: ctx.userId },
    update: { value: v.value as Prisma.InputJsonValue, source: "MANUAL", createdByUserId: ctx.userId },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "catalog.override.set", entity: "Product", entityId: prod.id, before: { field, value: (before?.value ?? null) as Prisma.InputJsonValue }, after: { field, value: v.value as Prisma.InputJsonValue } });
  revalidatePath("/catalog-manager/products");
  return { ok: true };
}

/** Removes an override so the store value is used again. */
export async function resetOverride(input: unknown): Promise<Result> {
  const ctx = await marketer();
  if (!ctx) return { ok: false, error: NO_PERMISSION };
  const p = z.object({ productId: z.string().min(1).max(40), field: z.string().max(40) }).safeParse(input);
  if (!p.success || !isOverrideField(p.data.field)) return { ok: false, error: "That edit is not valid." };
  const [prod] = await ownedProducts(ctx.orgId, [p.data.productId]);
  if (!prod) return { ok: false, error: "We could not find that product." };
  const row = await db.productOverride.findUnique({ where: { orgId_productId_field: { orgId: ctx.orgId, productId: prod.id, field: p.data.field } }, select: { value: true } });
  if (!row) return { ok: true };
  await db.productOverride.deleteMany({ where: { orgId: ctx.orgId, productId: prod.id, field: p.data.field } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "catalog.override.reset", entity: "Product", entityId: prod.id, before: { field: p.data.field, value: row.value as Prisma.InputJsonValue } });
  revalidatePath("/catalog-manager/products");
  return { ok: true };
}

// ---------- Bulk edit ----------
const transformSchema: z.ZodType<Transform> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set"), value: z.union([z.string().max(5000), z.number()]) }),
  z.object({ kind: z.literal("prefix"), value: z.string().min(1).max(100) }),
  z.object({ kind: z.literal("suffix"), value: z.string().min(1).max(100) }),
  z.object({ kind: z.literal("find_replace"), find: z.string().min(1).max(100), replace: z.string().max(100), ignoreCase: z.boolean().optional() }),
  z.object({ kind: z.literal("percent"), value: z.number().min(-90).max(500) }),
]);
const bulkSchema = z.object({ ids: z.array(z.string().max(40)).min(1).max(MAX_BULK), field: z.enum(OVERRIDE_FIELDS), transform: transformSchema });

export interface BulkPreviewRow { id: string; name: string; before: string; after: string; error?: string; skip?: boolean }

const show = (v: unknown) => (v === null || v === undefined ? "Not set" : typeof v === "object" ? JSON.stringify(v) : String(v));

async function planBulk(orgId: string, raw: unknown): Promise<{ error: string } | { field: OverrideField; rows: (BulkPreviewRow & { value?: unknown })[] }> {
  const p = bulkSchema.safeParse(raw);
  if (!p.success) return { error: `Pick up to ${MAX_BULK} products, a field and a change.` };
  const { field, transform } = p.data;
  if (field === "EXCLUDE") return { error: "Use the Exclude action on a single product for now." };
  const textual = field !== "PRICE_OVERRIDE";
  if (transform.kind === "percent" && field !== "PRICE_OVERRIDE") return { error: "A percent change only works on price." };
  if (textual && transform.kind === "set" && typeof transform.value !== "string") return { error: "Enter text for this field." };
  const ids = [...new Set(p.data.ids)];
  const prods = await db.product.findMany({ where: { id: { in: ids }, store: { orgId } }, select: { id: true, title: true, imageUrl: true, minPrice: true, totalInventory: true, variants: { select: { price: true } } } });
  const ovs = await db.productOverride.findMany({ where: { orgId, productId: { in: ids }, field }, select: { productId: true, value: true } });
  const ovBy = new Map(ovs.map((o) => [o.productId, o.value]));
  const rows = prods.map((pr) => {
    const storeVal: string | number | null = field === "TITLE" ? pr.title : field === "PRICE_OVERRIDE" ? Number(pr.minPrice.toString()) : field === "IMAGE_URL" ? pr.imageUrl : field === "AVAILABILITY" ? (pr.totalInventory > 0 ? "in stock" : "out of stock") : null;
    if (field === "PRICE_OVERRIDE" && new Set(pr.variants.map((v) => Number(v.price.toString()))).size > 1) {
      return { id: pr.id, name: pr.title, before: show(storeVal), after: show(storeVal), error: "This product has variants at different prices, so one price would be wrong for some of them. Skipped.", skip: true } as BulkPreviewRow & { value?: unknown };
    }
    const cur = (ovBy.get(pr.id) as string | number | undefined) ?? storeVal;
    const next = applyTransform(cur ?? null, transform);
    if (next === null) return { id: pr.id, name: pr.title, before: show(cur), after: show(cur), skip: true } as BulkPreviewRow & { value?: unknown };
    const v = parseOverrideValue(field, next);
    return v.ok ? { id: pr.id, name: pr.title, before: show(cur), after: show(v.value), value: v.value } : { id: pr.id, name: pr.title, before: show(cur), after: show(next), error: v.error, skip: true };
  });
  return { field, rows };
}

export async function previewBulk(input: unknown): Promise<Result<{ rows: BulkPreviewRow[]; changes: number }>> {
  const ctx = await marketer();
  if (!ctx) return { ok: false, error: NO_PERMISSION };
  const plan = await planBulk(ctx.orgId, input);
  if ("error" in plan) return { ok: false, error: plan.error };
  const rows = plan.rows.map(({ id, name, before, after, error, skip }) => ({ id, name, before, after, error, skip }));
  return { ok: true, rows: rows.slice(0, 200), changes: plan.rows.filter((r) => !r.skip).length };
}

export async function applyBulk(input: unknown): Promise<Result<{ changed: number; skipped: number }>> {
  const ctx = await marketer();
  if (!ctx) return { ok: false, error: NO_PERMISSION };
  const plan = await planBulk(ctx.orgId, input);
  if ("error" in plan) return { ok: false, error: plan.error };
  const todo = plan.rows.filter((r) => !r.skip && r.value !== undefined);
  if (!todo.length) return { ok: false, error: "Nothing would change with this edit." };
  await db.$transaction(todo.map((r) => db.productOverride.upsert({
    where: { orgId_productId_field: { orgId: ctx.orgId, productId: r.id, field: plan.field } },
    create: { orgId: ctx.orgId, productId: r.id, field: plan.field, value: r.value as Prisma.InputJsonValue, source: "BULK", createdByUserId: ctx.userId },
    update: { value: r.value as Prisma.InputJsonValue, source: "BULK", createdByUserId: ctx.userId },
  })));
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "catalog.override.bulk", entity: "Product", after: { field: plan.field, label: FIELD_LABEL[plan.field], count: todo.length, productIds: todo.slice(0, 50).map((r) => r.id) } });
  revalidatePath("/catalog-manager/products");
  return { ok: true, changed: todo.length, skipped: plan.rows.length - todo.length };
}

/** CSV of every product matching the current filters (up to 5,000). Read-only. */
export async function exportProductsCsv(sp: Record<string, string>): Promise<Result<{ csv: string }>> {
  const ctx = await requireOrgContext();
  const { toCsv } = await import("@/components/data/csv");
  const res = await listProducts(ctx.orgId, parseProductQuery(sp), { all: true });
  const csv = toCsv(
    ["Product", "Status", "Availability", "Price (INR)", "Gender", "Options", "Meta", "Google", "Has edits", "Last updated"],
    res.rows.map((r: ProductRow) => [r.name, r.status, r.availability, r.price, r.gender ?? "", r.variants,
      r.platforms.find((p) => p.platform === "META")?.status ?? "", r.platforms.find((p) => p.platform === "GOOGLE")?.status ?? "",
      Object.keys(r.overrides).length ? "Yes" : "No", r.addedAt.slice(0, 10)]),
  );
  return { ok: true, csv };
}
