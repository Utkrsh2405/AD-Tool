"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { emitNotification } from "@/server/notifications/emit";
import { customKeyFromLabel, validateCustomDimension, MAX_CUSTOM_DIMENSIONS } from "@/lib/ai-hooks/dimensions";
import { claimTagging, getAiHooksConfig, saveTaggingState, setAiHooksEnabled, type TaggingState } from "./config";
import { enqueueTagging, isTaggingBusy, planTagging, runTaggingForOrg, type TaggingPlan } from "./runner";
import { isAiConfigured } from "@/server/ai/client";

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;
const PATHS = ["/creative-manager/hooks/ai", "/creative-manager/agent"];
const refresh = () => PATHS.forEach((p) => revalidatePath(p));

export async function requestAiHooksAccess(note?: string): Promise<Ok<{ alreadyPending: boolean }> | Fail> {
  const ctx = await requireOrgContext();
  const cfg = await getAiHooksConfig(ctx.orgId);
  if (cfg.enabled) return { ok: false, error: "AI Hooks is already turned on for your account." };
  const pending = await db.hookAccessRequest.findFirst({ where: { orgId: ctx.orgId, status: "PENDING" } });
  if (pending) return { ok: true, alreadyPending: true };
  const row = await db.hookAccessRequest.create({ data: { orgId: ctx.orgId, userId: ctx.userId, note: note?.trim().slice(0, 500) || null } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "ai-hooks.access.requested", entity: "HookAccessRequest", entityId: row.id, after: { note: row.note } });
  await emitNotification({
    orgId: ctx.orgId, type: "ACTIVITY", entityType: "CREATIVE", entityId: row.id,
    title: "AI Hooks access was requested",
    body: "A team member would like to use AI Hooks. An admin can turn it on from the AI Hooks page.",
    dedupeKey: `ai-hooks-access:${row.id}`,
  });
  refresh();
  return { ok: true, alreadyPending: false };
}

/** Admin switch. Turning it on needs an explicit yes to sending images and ad text to Anthropic. */
export async function setAiHooksEnabledAction(enabled: boolean, acknowledgedDataShare = false): Promise<Ok | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can turn AI Hooks on or off." };
  if (enabled && !acknowledgedDataShare) return { ok: false, error: "Please confirm that your ad images and ad text can be sent to Anthropic." };
  const r = await setAiHooksEnabled(ctx.orgId, enabled);
  if (r.before !== r.after) {
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: enabled ? "ai-hooks.enabled" : "ai-hooks.disabled", entity: "OrgSettings", before: { aiHooksEnabled: r.before }, after: { aiHooksEnabled: r.after, dataSharedWithAnthropic: enabled } });
  }
  if (enabled) await db.hookAccessRequest.updateMany({ where: { orgId: ctx.orgId, status: "PENDING" }, data: { status: "APPROVED" } });
  refresh();
  return { ok: true };
}

export async function addCustomDimension(label: string, description: string): Promise<Ok<{ key: string }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to add a dimension." };
  const bad = validateCustomDimension(label, description);
  if (bad) return { ok: false, error: bad };
  const count = await db.aiHookDimension.count({ where: { orgId: ctx.orgId, isCustom: true, isEnabled: true } });
  if (count >= MAX_CUSTOM_DIMENSIONS) return { ok: false, error: `You can add up to ${MAX_CUSTOM_DIMENSIONS} dimensions of your own.` };
  const key = customKeyFromLabel(label);
  const existing = await db.aiHookDimension.findUnique({ where: { orgId_key: { orgId: ctx.orgId, key } } });
  if (existing?.isEnabled) return { ok: false, error: "You already have a dimension with that name." };
  await db.aiHookDimension.upsert({
    where: { orgId_key: { orgId: ctx.orgId, key } },
    create: { orgId: ctx.orgId, key, label: label.trim(), description: description.trim(), isCustom: true },
    update: { label: label.trim(), description: description.trim(), isEnabled: true },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "ai-hooks.dimension.added", entity: "AiHookDimension", entityId: key, after: { label: label.trim() } });
  refresh();
  return { ok: true, key };
}

export async function removeCustomDimension(key: string): Promise<Ok | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to remove a dimension." };
  const r = await db.aiHookDimension.updateMany({ where: { orgId: ctx.orgId, key, isCustom: true }, data: { isEnabled: false } });
  if (!r.count) return { ok: false, error: "That dimension no longer exists." };
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "ai-hooks.dimension.removed", entity: "AiHookDimension", entityId: key });
  refresh();
  return { ok: true };
}

export async function getTaggingPlanAction(): Promise<Ok<{ plan: TaggingPlan }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ANALYST")) return { ok: false, error: "You do not have access to this." };
  return { ok: true, plan: await planTagging(ctx.orgId) };
}

export async function getTaggingProgressAction(): Promise<Ok<{ state: TaggingState; enabled: boolean }> | Fail> {
  const ctx = await requireOrgContext();
  const c = await getAiHooksConfig(ctx.orgId);
  return { ok: true, state: c.tagging, enabled: c.enabled };
}

/** Starts tagging after the person has seen the cost estimate. Needs Marketer, AI Hooks on, and an AI key. */
export async function startTaggingAction(): Promise<Ok<{ mode: "QUEUED" | "INLINE"; tagged?: number }> | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to run tagging." };
  const cfg = await getAiHooksConfig(ctx.orgId);
  if (!cfg.enabled) return { ok: false, error: "Turn on AI Hooks first." };
  if (!(await isAiConfigured())) return { ok: false, error: "AI is not set up yet, so nothing can be tagged." };
  if (await isTaggingBusy(ctx.orgId)) return { ok: false, error: "Tagging is already running. Please wait for it to finish." };
  const plan = await planTagging(ctx.orgId);
  if (plan.pendingCreatives === 0) return { ok: false, error: "Every creative is already tagged. Nothing to do." };
  if (!(await claimTagging(ctx.orgId, plan.pendingCreatives))) return { ok: false, error: "Tagging is already running. Please wait for it to finish." };
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "ai-hooks.tagging.started", entity: "AiHookTag", after: { creatives: plan.pendingCreatives, estimatedCostInr: plan.estimatedCostInr } });
  if (await enqueueTagging(ctx.orgId, ctx.userId)) {
    refresh();
    return { ok: true, mode: "QUEUED" };
  }
  // No queue: tag a small batch right here so the feature still works. The rest can be run again.
  const r = await runTaggingForOrg(ctx.orgId, { maxCreatives: 10, userId: ctx.userId });
  refresh();
  return { ok: true, mode: "INLINE", tagged: r.tagged };
}
