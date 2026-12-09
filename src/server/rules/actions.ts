"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { MAX_AUTO_BUDGET_INCREASE_PCT, parseWindow } from "./conditions";
import { executeRun, findMatches, hardBudgetCap } from "./evaluate";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const conditionSchema = z.object({
  metric: z.enum(["spend", "roas", "cpa", "ctr", "impressions", "purchases", "frequency"]),
  op: z.enum([">", "<", ">=", "<="]),
  value: z.number().finite().min(0).max(1e9),
  window: z.string().refine((w) => parseWindow(w) !== null, "Pick a window between 1 and 30 days"),
  consecutive: z.boolean().optional(),
});

const ruleSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Give the rule a name").max(80),
  platform: z.enum(["META", "GOOGLE"]).nullable(),
  scope: z.object({
    level: z.enum(["CAMPAIGN", "ADSET"]),
    categories: z.array(z.enum(["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"])).optional(),
    nameContains: z.string().trim().max(80).optional(),
    minSpend: z.number().min(0).max(1e7).optional(),
    minBudget: z.number().positive().max(1e7).optional(),
  }),
  conditions: z.array(conditionSchema).min(1, "Add at least one condition").max(5),
  actionType: z.enum(["PAUSE", "ENABLE", "BUDGET_INCREASE_PCT", "BUDGET_DECREASE_PCT", "SET_BUDGET", "NOTIFY_ONLY"]),
  actionValue: z.number().positive().max(1e7).nullable(),
  maxBudgetCap: z.number().positive().max(1e7).nullable(),
  cooldownHours: z.number().int().min(1).max(720),
  notifyEmails: z.array(z.string().email()).max(10),
  requireApproval: z.boolean(),
  /** Required (typed "NO APPROVAL") when turning approval off. */
  confirmText: z.string().optional(),
});
export type RuleInput = z.infer<typeof ruleSchema>;

export async function saveRule(raw: unknown): Promise<Result<{ id: string }>> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to edit rules." };
  const p = ruleSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check the form." };
  const r = p.data;

  const existing = r.id ? await db.automationRule.findFirst({ where: { id: r.id, orgId: ctx.orgId } }) : null;
  if (r.id && !existing) return { ok: false, error: "That rule no longer exists." };

  const needsAdmin = !r.requireApproval || existing?.requireApproval === false;
  if (needsAdmin && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can create or edit rules that act without approval." };
  if (!r.requireApproval && existing?.requireApproval !== false && r.confirmText?.trim().toUpperCase() !== "NO APPROVAL") {
    return { ok: false, error: 'To act without approval, type "NO APPROVAL" to confirm.' };
  }

  const budgetAction = ["BUDGET_INCREASE_PCT", "BUDGET_DECREASE_PCT", "SET_BUDGET"].includes(r.actionType);
  if (budgetAction && r.actionValue == null) return { ok: false, error: "Enter how much to change the budget." };
  if (r.actionType === "BUDGET_DECREASE_PCT" && (r.actionValue ?? 0) >= 100) return { ok: false, error: "A budget cannot be lowered by 100% or more." };
  if (r.actionType === "BUDGET_INCREASE_PCT" && (r.actionValue ?? 0) > MAX_AUTO_BUDGET_INCREASE_PCT && !r.maxBudgetCap) {
    return { ok: false, error: `Raises above ${MAX_AUTO_BUDGET_INCREASE_PCT}% need a maximum daily budget.` };
  }
  if (r.actionType === "SET_BUDGET" && !r.maxBudgetCap) return { ok: false, error: "Setting a fixed budget needs a maximum daily budget." };
  if (r.maxBudgetCap && r.maxBudgetCap > hardBudgetCap()) return { ok: false, error: `Maximum daily budget cannot exceed the account limit of ₹${hardBudgetCap()}.` };

  if (r.scope.minBudget && r.maxBudgetCap && r.scope.minBudget > r.maxBudgetCap) return { ok: false, error: "The lowest daily budget cannot be higher than the highest." };
  const data = {
    name: r.name, platform: r.platform, scope: r.scope as Prisma.InputJsonValue, conditions: r.conditions as Prisma.InputJsonValue,
    actionType: r.actionType, actionValue: budgetAction ? r.actionValue : null, maxBudgetCap: budgetAction ? r.maxBudgetCap : null,
    cooldownHours: r.cooldownHours, notifyEmails: r.notifyEmails, requireApproval: r.requireApproval,
  };
  const saved = existing
    ? await db.automationRule.update({ where: { id: existing.id }, data })
    : await db.automationRule.create({ data: { ...data, orgId: ctx.orgId, isEnabled: true } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: existing ? "rule.updated" : "rule.created", entity: "rule", entityId: saved.id,
    before: existing ? ({ requireApproval: existing.requireApproval, actionType: existing.actionType } as Prisma.InputJsonValue) : undefined,
    after: { name: saved.name, requireApproval: saved.requireApproval, actionType: saved.actionType } as Prisma.InputJsonValue,
  });
  revalidatePath("/rules");
  return { ok: true, id: saved.id };
}

export async function toggleRule(id: string, enabled: boolean): Promise<Result> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const rule = await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (enabled && !rule.requireApproval && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can switch on a rule that acts without approval." };
  await db.automationRule.update({ where: { id }, data: { isEnabled: enabled } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: enabled ? "rule.enabled" : "rule.disabled", entity: "rule", entityId: id });
  revalidatePath("/rules");
  return { ok: true };
}

export async function deleteRule(id: string): Promise<Result> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can delete rules." };
  const rule = await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  await db.automationRule.delete({ where: { id } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "rule.deleted", entity: "rule", entityId: id, before: { name: rule.name } });
  revalidatePath("/rules");
  return { ok: true };
}

async function loadRun(runId: string, orgId: string) {
  return db.ruleRun.findFirst({ where: { id: runId, rule: { orgId } }, include: { rule: true } });
}

export async function approveRun(runId: string): Promise<Result<{ message: string }>> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to approve." };
  const run = await loadRun(runId, ctx.orgId);
  if (!run) return { ok: false, error: "That item no longer exists." };
  // Atomic claim so a double-click or two people cannot apply it twice.
  const claim = await db.ruleRun.updateMany({ where: { id: runId, status: "PENDING_APPROVAL", approvedById: null }, data: { approvedById: ctx.userId } });
  if (claim.count === 0) return { ok: false, error: "This was already handled." };
  const out = await executeRun(run.rule, { ...run, approvedById: ctx.userId }, ctx.userId);
  revalidatePath("/rules");
  return out.status === "APPLIED" ? { ok: true, message: out.message } : { ok: false, error: out.message };
}

export async function dismissRun(runId: string): Promise<Result> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const run = await loadRun(runId, ctx.orgId);
  if (!run) return { ok: false, error: "That item no longer exists." };
  const res = await db.ruleRun.updateMany({
    where: { id: runId, status: "PENDING_APPROVAL", approvedById: null },
    data: { status: "SKIPPED", message: "Dismissed by you. Nothing was changed.", approvedById: ctx.userId },
  });
  if (res.count === 0) return { ok: false, error: "This was already handled." };
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "rule.dismissed", entity: "rule", entityId: run.ruleId, after: { entityExtId: run.entityExtId } });
  revalidatePath("/rules");
  return { ok: true };
}

/** Dry run: what would this rule do right now? Writes nothing. */
export async function runNow(ruleId: string): Promise<Result<{ evaluated: number; items: { name: string; why: string; action: string }[]; note: string }>> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access." };
  const rule = await db.automationRule.findFirst({ where: { id: ruleId, orgId: ctx.orgId } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (rule.entityType !== "CAMPAIGN" && rule.entityType !== "ADSET") return { ok: false, error: "Use the preview for this kind of rule." };
  const r = await findMatches(rule, new Date());
  const items = r.matches.map((m) => ({
    name: m.entity.name,
    why: m.snapshot.conditions.map((c) => c.text).join(" and "),
    action: m.blockedReason ? `Would skip: ${m.blockedReason}` : m.snapshot.budget ? `Budget ₹${m.snapshot.budget.current} to ₹${m.snapshot.budget.proposed}` : rule.actionType === "PAUSE" ? "Pause" : rule.actionType === "ENABLE" ? "Turn on" : "Alert only",
  }));
  const note = items.length === 0
    ? `Nothing matches right now (${r.evaluated} checked, ${r.skipped} skipped for cooldown or low data).`
    : `This rule would act on ${items.length} item${items.length > 1 ? "s" : ""} today. Nothing has been changed.`;
  return { ok: true, evaluated: r.evaluated, items, note };
}
