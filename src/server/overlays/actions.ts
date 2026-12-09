"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { buildSpec, estimateRun, planProducts, type Estimate, type OverlaySpec } from "@/lib/overlays/core";
import { createRun, loadFacts, loadOverlayState } from "./store";

const input = z.object({
  template: z.enum(["SALE_BADGE", "PRICE_DROP", "FREE_SHIPPING", "LOW_STOCK", "CUSTOM"]),
  customText: z.string().max(200).optional(),
  position: z.enum(["TOP_LEFT", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_RIGHT", "BOTTOM_BAR"]).optional(),
  tone: z.enum(["ACCENT", "DANGER", "SUCCESS", "WARNING"]).optional(),
});

type Est = { ok: true; estimate: Estimate; skippedNoImage: number; skippedNotEligible: number } | { ok: false; error: string };

export async function estimateOverlayAction(raw: unknown): Promise<Est> {
  const ctx = await requireOrgContext();
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: "Check the overlay settings." };
  const spec = buildSpec(p.data.template, p.data.customText ? { ...p.data, customText: p.data.customText } : p.data);
  if ("error" in spec) return { ok: false, error: spec.error };
  const [facts, { ledger }] = await Promise.all([loadFacts(ctx.orgId), loadOverlayState(ctx.orgId)]);
  const plan = planProducts(spec as OverlaySpec, facts);
  return { ok: true, estimate: estimateRun(plan.rows.length, ledger.balance), skippedNoImage: plan.skippedNoImage, skippedNotEligible: plan.skippedNotEligible };
}

export async function generateOverlayAction(raw: unknown): Promise<{ ok: true; runId: string; credits: number; balance: number; count: number } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to run overlays." };
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: "Check the overlay settings." };
  const spec = buildSpec(p.data.template, p.data);
  if ("error" in spec) return { ok: false, error: spec.error };
  const facts = await loadFacts(ctx.orgId);
  const r = await createRun(ctx.orgId, spec, facts);
  if (!r.ok) return r;
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "overlay.run.created", entity: "OverlayRun", entityId: r.run.id, after: { template: spec.template, credits: r.run.credits, products: r.run.items.length } });
  revalidatePath("/catalog-manager/automation");
  return { ok: true, runId: r.run.id, credits: r.run.credits, balance: r.balance, count: r.run.items.length };
}
