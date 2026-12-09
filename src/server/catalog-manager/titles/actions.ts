"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { getAiUsageSummary, modelId } from "@/server/ai/client";
import { estimateTitleRun, type TitleCostEstimate } from "@/lib/catalog-manager/titles/cost";
import { maxLenFor, validateTitle, type TitlePlatform } from "@/lib/catalog-manager/titles/constraints";
import type { TitleStyle } from "@/lib/catalog-manager/titles/sample";
import { runCandidates, enqueueTitleRun, runTitleJob, type TitleRunPayload } from "./runner";
import { applyTitleOverrides } from "./overrides";
import type { Group, Rule } from "@/lib/productsets";

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;
const PATH = "/catalog-manager/titles";
const refresh = () => revalidatePath(PATH);
const NO_ACCESS = "You need Marketer access or higher to do this.";

const styleSchema = z.object({ brand: z.boolean(), productType: z.boolean(), attributes: z.boolean(), sizeColour: z.boolean() });
const platformSchema = z.enum(["GOOGLE", "META"]);

export interface RunPlan {
  configured: boolean;
  estimate: TitleCostEstimate;
  capped: boolean;
  totalMatching: number;
  maxLen: number;
  model: string;
}

async function plan(orgId: string, groupId: string | null, platforms: TitlePlatform[]): Promise<RunPlan | null> {
  const [cand, usage] = await Promise.all([runCandidates(orgId, groupId), getAiUsageSummary(orgId)]);
  if (!cand) return null;
  const estimate = estimateTitleRun({ products: cand.ids.length, capInr: usage.capInr, spentInr: usage.spentInr, configured: usage.configured, model: modelId() });
  return { configured: usage.configured, estimate, capped: cand.capped, totalMatching: cand.total, maxLen: maxLenFor(platforms), model: modelId() };
}

export async function getRunPlanAction(input: { groupId: string | null; platforms: string[] }): Promise<Ok<{ plan: RunPlan }> | Fail> {
  const ctx = await requireOrgContext();
  const platforms = z.array(platformSchema).parse(input.platforms);
  const p = await plan(ctx.orgId, input.groupId, platforms);
  return p ? { ok: true, plan: p } : { ok: false, error: "That asset group was not found or its rules are not valid." };
}

export async function startTitleRunAction(input: { groupId: string | null; platforms: string[]; style: TitleStyle }): Promise<Ok<{ runId: string; total: number; startedAt: string; inline: boolean }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: NO_ACCESS };
  const platforms = z.array(platformSchema).min(1).parse(input.platforms);
  const style = styleSchema.parse(input.style);
  const p = await plan(ctx.orgId, input.groupId, platforms);
  if (!p) return { ok: false, error: "That asset group was not found or its rules are not valid." };
  if (p.estimate.products === 0) return { ok: false, error: "No products to work on. Everything here already has a suggestion waiting for review." };
  if (p.configured && !p.estimate.withinCap) return { ok: false, error: "This run could go over your monthly AI budget. Pick a smaller group or raise the budget in Settings." };
  const payload: TitleRunPayload = { orgId: ctx.orgId, userId: ctx.userId, runId: randomUUID(), groupId: input.groupId, style, maxLen: p.maxLen };
  const startedAt = new Date().toISOString();
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "titles.run.started", entity: "GeneratedTitle", entityId: payload.runId, after: { products: p.estimate.products, sample: !p.configured } });
  const queued = await enqueueTitleRun(payload);
  if (!queued) void runTitleJob(payload).catch((e) => console.error("[titles] inline run failed", (e as Error).name));
  return { ok: true, runId: payload.runId, total: p.estimate.products, startedAt, inline: !queued };
}

export async function getRunProgressAction(input: { runId: string; startedAt: string }): Promise<Ok<{ done: boolean; created: number; flagged: number; message: string | null; stopped: boolean }> | Fail> {
  const ctx = await requireOrgContext();
  const since = new Date(input.startedAt);
  if (Number.isNaN(since.getTime())) return { ok: false, error: "Bad request." };
  const [rows, fin] = await Promise.all([
    db.generatedTitle.groupBy({ by: ["status"], where: { orgId: ctx.orgId, createdAt: { gte: since } }, _count: true }),
    db.auditLog.findFirst({ where: { orgId: ctx.orgId, action: "titles.run.finished", entityId: input.runId }, select: { after: true } }),
  ]);
  const count = (s: string) => rows.find((r) => r.status === s)?._count ?? 0;
  const after = (fin?.after ?? {}) as { stoppedBy?: string; message?: string | null };
  if (fin) refresh();
  return { ok: true, done: Boolean(fin), created: count("PENDING"), flagged: count("REJECTED"), message: after.message ?? null, stopped: after.stoppedBy === "AI_ERROR" };
}

export async function setGroupEnabledAction(id: string, enabled: boolean): Promise<Ok | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: NO_ACCESS };
  const r = await db.feedAssetGroup.updateMany({ where: { id, orgId: ctx.orgId }, data: { isEnabled: enabled } });
  if (!r.count) return { ok: false, error: "Asset group not found." };
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "titles.group.toggled", entity: "FeedAssetGroup", entityId: id, after: { enabled } });
  refresh();
  return { ok: true };
}

const groupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  platforms: z.array(platformSchema).min(1),
  vendor: z.string().trim().max(80).optional(),
  productType: z.string().trim().max(80).optional(),
  tag: z.string().trim().max(60).optional(),
});

export async function createAssetGroupAction(input: z.infer<typeof groupSchema>): Promise<Ok<{ id: string }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: NO_ACCESS };
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please give the group a name and pick at least one platform." };
  const v = parsed.data;
  const rules: Rule[] = [];
  if (v.vendor) rules.push({ field: "vendor", cmp: "=", value: v.vendor });
  if (v.productType) rules.push({ field: "product_type", cmp: "=", value: v.productType });
  if (v.tag) rules.push({ field: "tag", cmp: "has", value: v.tag });
  const tree: Group = { op: "AND", rules };
  const g = await db.feedAssetGroup.create({ data: { orgId: ctx.orgId, name: v.name, rule: JSON.parse(JSON.stringify(tree)), platforms: v.platforms, status: "ACTIVE" } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "titles.group.created", entity: "FeedAssetGroup", entityId: g.id, after: { name: v.name } });
  refresh();
  return { ok: true, id: g.id };
}

async function sourcesFor(orgId: string, productIds: string[]) {
  const rows = await db.product.findMany({
    where: { id: { in: productIds }, store: { orgId } },
    select: { id: true, title: true, productType: true, vendor: true, tags: true, variants: { select: { title: true }, take: 12 } },
  });
  return new Map(rows.map((r) => [r.id, { title: r.title, productType: r.productType, vendor: r.vendor, tags: r.tags, variantTitles: r.variants.map((v) => v.title ?? "").filter(Boolean) }]));
}

const idsSchema = z.array(z.string().max(40)).min(1).max(500);

/** Approve or reject suggestions. Approval re-checks the rules in code, so a blocked title can never be approved. */
export async function decideTitlesAction(input: { ids: string[]; decision: "APPROVED" | "REJECTED" }): Promise<Ok<{ changed: number; blocked: number }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: NO_ACCESS };
  const ids = idsSchema.parse(input.ids);
  const rows = await db.generatedTitle.findMany({ where: { id: { in: ids }, orgId: ctx.orgId, status: { in: ["PENDING", "APPROVED"] } } });
  let okIds = rows.map((r) => r.id);
  let blocked = 0;
  if (input.decision === "APPROVED") {
    const src = await sourcesFor(ctx.orgId, rows.map((r) => r.productId));
    okIds = rows
      .filter((r) => {
        const s = src.get(r.productId);
        const bad = !s || validateTitle(r.suggested, s, maxLenFor(["GOOGLE", "META"])).length > 0;
        if (bad) blocked++;
        return !bad;
      })
      .map((r) => r.id);
  }
  const res = await db.generatedTitle.updateMany({ where: { id: { in: okIds }, orgId: ctx.orgId }, data: { status: input.decision, decidedByUserId: ctx.userId } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: `titles.${input.decision.toLowerCase()}`, entity: "GeneratedTitle", after: { count: res.count, blocked } });
  refresh();
  return { ok: true, changed: res.count, blocked };
}

/** Writes approved titles as overrides (applied when the catalog is pushed). Nothing is written to Shopify. */
export async function applyApprovedTitlesAction(): Promise<Ok<{ applied: number }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: NO_ACCESS };
  const rows = await db.generatedTitle.findMany({ where: { orgId: ctx.orgId, status: "APPROVED" }, orderBy: { createdAt: "asc" }, take: 1000 });
  if (!rows.length) return { ok: false, error: "No approved titles to apply." };
  const src = await sourcesFor(ctx.orgId, rows.map((r) => r.productId));
  const good = rows.filter((r) => { const s = src.get(r.productId); return s && validateTitle(r.suggested, s, maxLenFor(["GOOGLE", "META"])).length === 0; });
  const latest = new Map(good.map((r) => [r.productId, r])); // newest approved wins per product
  const applied = await applyTitleOverrides(ctx.orgId, ctx.userId, [...latest.values()].map((r) => ({ productId: r.productId, title: r.suggested })));
  await db.generatedTitle.updateMany({ where: { id: { in: good.map((r) => r.id) }, orgId: ctx.orgId }, data: { status: "PUBLISHED", decidedByUserId: ctx.userId } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "titles.applied", entity: "ProductOverride", after: { applied } });
  refresh();
  revalidatePath("/catalog-manager/titles/analysis");
  return { ok: true, applied };
}
