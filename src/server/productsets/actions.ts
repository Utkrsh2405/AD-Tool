"use server";
import { revalidatePath } from "next/cache";
import type { Prisma, Role } from "@prisma/client";
import { requireOrgContext, type OrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { enqueueCatalog } from "@/server/queues";
import { validateTree, type RuleTree } from "@/lib/productsets";
import { previewRuleTree, evaluateSet } from "@/server/productsets/members";
import { deleteSetEverywhere, pushSet } from "@/server/productsets/push";
import { orgHasDemoData } from "@/server/demo/guard";

/** Demo orgs have no worker running: simulate the push inline so it finishes right away. Others go to the queue. */
async function dispatchPush(orgId: string, setId: string): Promise<void> {
  if (await orgHasDemoData(orgId)) { await pushSet(setId, { force: true }); return; }
  await enqueueCatalog({ kind: "push-set", setId, force: true });
}
import { deleteMetaSet } from "@/server/productsets/push-meta";
import { deleteGoogleSet } from "@/server/productsets/push-google";
import type { PreviewResult, SetInput, TargetInput } from "@/components/catalog/types";

type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
const MAX_SETS = 100;
const SLOT = /^custom_label_[0-4]$/;

async function guard(min: Role): Promise<{ ctx: OrgContext } | { error: string }> {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? { ctx } : { error: "You do not have permission to do this." };
}

function slugValue(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

/** Validates a form payload and checks that every target catalog belongs to this org. */
type Normalised = { error: string } | { name: string; tree: RuleTree; targets: TargetInput[]; autoRefresh: boolean };
async function normalise(orgId: string, input: SetInput): Promise<Normalised> {
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 80) return { error: "Give your product set a name (up to 80 characters)." };
  const v = validateTree(input.ruleTree);
  if (!v.ok) return { error: v.error };
  const ids = [...new Set((input.targets ?? []).map((t) => t.catalogId))];
  const catalogs = await db.catalog.findMany({
    where: { id: { in: ids }, connection: { orgId } },
    select: { id: true, platform: true },
  });
  if (catalogs.length !== ids.length) return { error: "One of the selected catalogs was not found." };
  const targets: TargetInput[] = [];
  for (const t of input.targets ?? []) {
    const cat = catalogs.find((c) => c.id === t.catalogId);
    if (!cat || targets.some((x) => x.catalogId === t.catalogId)) continue;
    if (cat.platform === "GOOGLE") {
      const value = slugValue(t.googleLabelValue ?? "");
      if (!SLOT.test(t.googleCustomLabel ?? "") || !value) return { error: "Pick a label slot and a label name for Google." };
      targets.push({ catalogId: cat.id, googleCustomLabel: t.googleCustomLabel, googleLabelValue: value });
    } else targets.push({ catalogId: cat.id });
  }
  return { name, tree: v.tree, targets, autoRefresh: !!input.autoRefresh };
}

const asJson = (t: RuleTree) => t as unknown as Prisma.InputJsonValue;

export async function createSet(input: SetInput): Promise<Result<{ id: string }>> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { orgId } = g.ctx;
  if ((await db.productSet.count({ where: { orgId } })) >= MAX_SETS) return { ok: false, error: `You can have up to ${MAX_SETS} product sets.` };
  const n = await normalise(orgId, input);
  if ("error" in n) return { ok: false, error: n.error };
  const set = await db.productSet.create({
    data: {
      orgId, storeId: null, name: n.name, ruleTree: asJson(n.tree), autoRefresh: n.autoRefresh, status: "ACTIVE",
      syncs: { create: n.targets.map((t) => ({ catalogId: t.catalogId, googleCustomLabel: t.googleCustomLabel, googleLabelValue: t.googleLabelValue })) },
    },
    select: { id: true },
  });
  try { await evaluateSet(set.id); } catch { /* the push job re-evaluates */ }
  if (n.targets.length) await dispatchPush(g.ctx.orgId, set.id).catch(() => undefined);
  revalidatePath("/catalog");
  return { ok: true, id: set.id };
}

export async function updateSet(id: string, input: SetInput): Promise<Result> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const { orgId } = g.ctx;
  const set = await db.productSet.findFirst({ where: { id, orgId, purpose: "SET" }, include: { syncs: { include: { catalog: { select: { platform: true } } } } } });
  if (!set) return { ok: false, error: "Product set not found." };
  const n = await normalise(orgId, input);
  if ("error" in n) return { ok: false, error: n.error };
  for (const s of set.syncs) {
    const next = n.targets.find((t) => t.catalogId === s.catalogId);
    const labelChanged = next && s.catalog.platform === "GOOGLE" && (next.googleCustomLabel !== s.googleCustomLabel || next.googleLabelValue !== s.googleLabelValue);
    if (!next || labelChanged) {
      try { await (s.catalog.platform === "META" ? deleteMetaSet(s.id) : deleteGoogleSet(s.id)); } catch { /* best effort cleanup */ }
    }
    if (!next) await db.productSetSync.deleteMany({ where: { id: s.id, productSetId: id } });
  }
  await db.productSet.update({ where: { id }, data: { name: n.name, ruleTree: asJson(n.tree), autoRefresh: n.autoRefresh } });
  for (const t of n.targets) {
    const data = { googleCustomLabel: t.googleCustomLabel ?? null, googleLabelValue: t.googleLabelValue ?? null, memberHash: null, lastStatus: "QUEUED" as const };
    await db.productSetSync.upsert({
      where: { productSetId_catalogId: { productSetId: id, catalogId: t.catalogId } },
      update: data,
      create: { productSetId: id, catalogId: t.catalogId, ...data },
    });
  }
  try { await evaluateSet(id); } catch { /* the push job re-evaluates */ }
  if (n.targets.length && set.status !== "PAUSED") await dispatchPush(g.ctx.orgId, id).catch(() => undefined);
  revalidatePath("/catalog");
  revalidatePath(`/catalog/${id}`);
  return { ok: true };
}

export async function deleteSet(id: string): Promise<Result> {
  const g = await guard("ADMIN");
  if ("error" in g) return { ok: false, error: g.error };
  const set = await db.productSet.findFirst({ where: { id, orgId: g.ctx.orgId, purpose: "SET" }, select: { id: true } });
  if (!set) return { ok: false, error: "Product set not found." };
  try { await deleteSetEverywhere(id); } catch { /* still remove locally */ }
  await db.productSet.deleteMany({ where: { id, orgId: g.ctx.orgId } });
  revalidatePath("/catalog");
  return { ok: true };
}

export async function pushNow(id: string): Promise<Result> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const set = await db.productSet.findFirst({ where: { id, orgId: g.ctx.orgId, purpose: "SET" }, select: { status: true } });
  if (!set) return { ok: false, error: "Product set not found." };
  if (set.status === "PAUSED") return { ok: false, error: "This set is paused. Resume it first." };
  await db.productSetSync.updateMany({ where: { productSetId: id }, data: { lastStatus: "QUEUED" } });
  await dispatchPush(g.ctx.orgId, id);
  revalidatePath("/catalog");
  revalidatePath(`/catalog/${id}`);
  return { ok: true };
}

export async function setPaused(id: string, paused: boolean): Promise<Result> {
  const g = await guard("MARKETER");
  if ("error" in g) return { ok: false, error: g.error };
  const r = await db.productSet.updateMany({ where: { id, orgId: g.ctx.orgId }, data: { status: paused ? "PAUSED" : "ACTIVE" } });
  if (!r.count) return { ok: false, error: "Product set not found." };
  if (!paused) await dispatchPush(g.ctx.orgId, id).catch(() => undefined);
  revalidatePath("/catalog");
  revalidatePath(`/catalog/${id}`);
  return { ok: true };
}

export async function previewTree(tree: unknown): Promise<PreviewResult> {
  const ctx = await requireOrgContext();
  const v = validateTree(tree);
  if (!v.ok) return { ok: false, error: v.error };
  const p = await previewRuleTree(ctx.orgId, v.tree, 8);
  return { ok: true, ...p };
}
