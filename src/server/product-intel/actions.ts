"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma, Role } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext, type OrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { validateTree } from "@/lib/productsets";
import { evaluateSet, previewRuleTree } from "@/server/productsets/members";
import { validateSavedReport } from "@/server/reports/views";
import type { InsightRow } from "@/server/analytics/product-insights";
import type { PreviewResult } from "@/components/catalog/types";
import { parseAnalyticsParams } from "./params";
import { loadAnalytics, type AnalyticsResult } from "./query";

type Fail = { ok: false; error: string };
const FRIENDLY = "Something went wrong on our side. Please try again in a moment.";
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date range.");

async function guard(min: Role): Promise<{ ctx: OrgContext } | Fail> {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? { ctx } : { ok: false, error: "You do not have permission to do this." };
}

// ---------- Product analytics ----------
const reportSchema = z.object({
  name: z.string().trim().min(1, "Give your report a name.").max(80, "Report names can be up to 80 characters."),
  reportKey: z.string().max(60),
  viewId: z.string().max(60),
  analyzeBy: z.string().max(30).optional(),
  from: day, to: day,
  columns: z.array(z.string().max(40)).min(1, "Choose at least one column.").max(40),
  filters: z.record(z.unknown()).optional(),
});

/** Saves the current view as a ReportDefinition (kind PRODUCT_ANALYTICS). */
export async function saveAnalyticsReport(input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const g = await guard("MARKETER");
  if ("error" in g) return g;
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the report details." };
  const bad = validateSavedReport({ ...parsed.data });
  if (bad) return { ok: false, error: bad };
  const { ctx } = g;
  try {
    const count = await db.reportDefinition.count({ where: { orgId: ctx.orgId, kind: "PRODUCT_ANALYTICS" } });
    if (count >= 50) return { ok: false, error: "You can save up to 50 product reports. Delete one first." };
    const d = parsed.data;
    const def = await db.reportDefinition.create({
      data: {
        orgId: ctx.orgId, kind: "PRODUCT_ANALYTICS", name: d.name,
        config: { reportKey: d.reportKey, viewId: d.viewId, analyzeBy: d.analyzeBy ?? "product", from: d.from, to: d.to, columns: d.columns, filters: (d.filters ?? {}) as Prisma.InputJsonObject } as Prisma.InputJsonObject,
      },
      select: { id: true },
    });
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "product-report.saved", entity: "ReportDefinition", entityId: def.id, after: { name: d.name, viewId: d.viewId } });
    revalidatePath("/product-intelligence/analytics");
    return { ok: true, id: def.id };
  } catch {
    return { ok: false, error: FRIENDLY };
  }
}

export async function deleteAnalyticsReport(id: string): Promise<{ ok: true } | Fail> {
  const g = await guard("MARKETER");
  if ("error" in g) return g;
  const r = await db.reportDefinition.findFirst({ where: { id, orgId: g.ctx.orgId, kind: "PRODUCT_ANALYTICS" }, select: { id: true, name: true } });
  if (!r) return { ok: false, error: "That report no longer exists." };
  await db.reportDefinition.delete({ where: { id } });
  await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "product-report.deleted", entity: "ReportDefinition", entityId: id, before: { name: r.name } });
  revalidatePath("/product-intelligence/analytics");
  return { ok: true };
}

/** Every row for the current filters (the table only holds one page). Capped so a huge catalogue cannot hang the server. */
export async function exportAnalyticsRows(input: { query: Record<string, string>; from: string; to: string }): Promise<{ ok: true; rows: InsightRow[]; totals: AnalyticsResult["totals"]; truncated: boolean } | Fail> {
  const ctx = await requireOrgContext();
  const range = z.object({ from: day, to: day }).safeParse(input);
  if (!range.success || input.from > input.to) return { ok: false, error: "Pick a valid date range." };
  try {
    const res = await loadAnalytics(ctx.orgId, range.data, parseAnalyticsParams(input.query), true);
    const cap = 20000;
    return { ok: true, rows: res.rows.slice(0, cap), totals: res.totals, truncated: res.rows.length > cap };
  } catch {
    return { ok: false, error: "We could not prepare the download. Please try again." };
  }
}

// ---------- Product groups (ProductSet.purpose = GROUP; never pushed to ad platforms) ----------
const groupSchema = z.object({
  name: z.string().trim().min(1, "Give your group a name.").max(80, "Group names can be up to 80 characters."),
  description: z.string().trim().max(200, "Keep the description under 200 characters.").optional(),
  ruleTree: z.unknown(),
});
const MAX_GROUPS = 100;

export async function previewGroupTree(tree: unknown): Promise<PreviewResult> {
  const ctx = await requireOrgContext();
  const v = validateTree(tree);
  if (!v.ok) return { ok: false, error: v.error };
  try {
    return { ok: true, ...(await previewRuleTree(ctx.orgId, v.tree, 8)) };
  } catch {
    return { ok: false, error: "Could not load the preview. Please try again." };
  }
}

export async function createGroup(input: unknown): Promise<{ ok: true; id: string } | Fail> {
  const g = await guard("MARKETER");
  if ("error" in g) return g;
  const p = groupSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the group details." };
  const v = validateTree(p.data.ruleTree);
  if (!v.ok) return { ok: false, error: v.error };
  const { ctx } = g;
  try {
    if ((await db.productSet.count({ where: { orgId: ctx.orgId, purpose: "GROUP" } })) >= MAX_GROUPS) return { ok: false, error: `You can have up to ${MAX_GROUPS} product groups.` };
    const row = await db.productSet.create({
      data: { orgId: ctx.orgId, name: p.data.name, description: p.data.description || null, ruleTree: v.tree as unknown as Prisma.InputJsonValue, purpose: "GROUP", status: "ACTIVE", autoRefresh: true },
      select: { id: true },
    });
    try { await evaluateSet(row.id); } catch { /* re-evaluated by the refresh job */ }
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "product-group.created", entity: "ProductSet", entityId: row.id, after: { name: p.data.name } });
    revalidatePath("/product-intelligence/groups");
    return { ok: true, id: row.id };
  } catch {
    return { ok: false, error: FRIENDLY };
  }
}

export async function updateGroup(id: string, input: unknown): Promise<{ ok: true } | Fail> {
  const g = await guard("MARKETER");
  if ("error" in g) return g;
  const p = groupSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the group details." };
  const v = validateTree(p.data.ruleTree);
  if (!v.ok) return { ok: false, error: v.error };
  const { ctx } = g;
  try {
    const before = await db.productSet.findFirst({ where: { id, orgId: ctx.orgId, purpose: "GROUP" }, select: { name: true } });
    if (!before) return { ok: false, error: "That group no longer exists." };
    await db.productSet.update({ where: { id }, data: { name: p.data.name, description: p.data.description || null, ruleTree: v.tree as unknown as Prisma.InputJsonValue } });
    try { await evaluateSet(id); } catch { /* re-evaluated by the refresh job */ }
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "product-group.updated", entity: "ProductSet", entityId: id, before: { name: before.name }, after: { name: p.data.name } });
    revalidatePath("/product-intelligence/groups");
    revalidatePath(`/product-intelligence/groups/${id}`);
    return { ok: true };
  } catch {
    return { ok: false, error: FRIENDLY };
  }
}

export async function deleteGroup(id: string): Promise<{ ok: true } | Fail> {
  const g = await guard("ADMIN");
  if ("error" in g) return g;
  const row = await db.productSet.findFirst({ where: { id, orgId: g.ctx.orgId, purpose: "GROUP" }, select: { name: true } });
  if (!row) return { ok: false, error: "That group no longer exists." };
  try {
    await db.productSet.delete({ where: { id } });
    await logAudit({ orgId: g.ctx.orgId, userId: g.ctx.userId, action: "product-group.deleted", entity: "ProductSet", entityId: id, before: { name: row.name } });
    revalidatePath("/product-intelligence/groups");
    return { ok: true };
  } catch {
    return { ok: false, error: FRIENDLY };
  }
}
