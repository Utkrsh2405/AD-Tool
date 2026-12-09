"use server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { hardBudgetCap } from "@/server/rules/evaluate";
import { updateOrgSettings } from "@/server/org-settings";
import {
  MANAGED_RULES, MAX_WHATSAPP_NUMBERS, cooldownForFrequency, parseWhatsappNumbers, validateBudgetForm,
  type BudgetRuleForm, type ManagedKind, type RunFrequency,
} from "./model";
import { formToRuleData } from "./budget-rule";
import { DAILY_REPORT_NAME, ENGINE_EVALUATES_CREATIVE_AD_RULES, getExtras, saveExtras } from "./store";

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BM = "/campaign-manager/automation";
const CM = "/creative-manager/automation";

async function need(min: "MARKETER" | "ADMIN") {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? { ctx } : { fail: { ok: false, error: min === "ADMIN" ? "Only an Admin can change this." : "You need Marketer access to change this." } as Fail };
}

/* ---------------- Budget optimization ---------------- */
export async function saveBudgetRule(form: BudgetRuleForm, id?: string, confirmText?: string): Promise<Ok<{ id: string }> | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const err = validateBudgetForm(form, hardBudgetCap());
  if (err) return { ok: false, error: err };
  const existing = id ? await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId, entityType: "CAMPAIGN" } }) : null;
  if (id && !existing) return { ok: false, error: "That rule no longer exists." };
  const needsAdmin = !form.requireApproval || existing?.requireApproval === false;
  if (needsAdmin && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can create or edit rules that act without approval." };
  if (!form.requireApproval && existing?.requireApproval !== false && confirmText?.trim().toUpperCase() !== "NO APPROVAL") {
    return { ok: false, error: 'To act without approval, type "NO APPROVAL" to confirm.' };
  }
  const data = formToRuleData(form);
  const saved = existing
    ? await db.automationRule.update({ where: { id: existing.id }, data })
    : await db.automationRule.create({ data: { ...data, orgId: ctx.orgId, isEnabled: true } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: existing ? "automation.budget_rule.updated" : "automation.budget_rule.created",
    entity: "rule", entityId: saved.id,
    before: existing ? ({ requireApproval: existing.requireApproval, actionType: existing.actionType } as Prisma.InputJsonValue) : undefined,
    after: { name: saved.name, requireApproval: saved.requireApproval, actionType: saved.actionType, minBudget: form.minBudget, maxBudget: form.maxBudget } as Prisma.InputJsonValue,
  });
  revalidatePath(BM);
  return { ok: true, id: saved.id };
}

export async function duplicateBudgetRule(id: string): Promise<Ok | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const r = await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId, entityType: "CAMPAIGN" } });
  if (!r) return { ok: false, error: "That rule no longer exists." };
  const copy = await db.automationRule.create({
    data: {
      orgId: ctx.orgId, name: `${r.name} (copy)`.slice(0, 80), isEnabled: false, requireApproval: r.requireApproval, platform: r.platform,
      scope: r.scope as Prisma.InputJsonValue, conditions: r.conditions as Prisma.InputJsonValue, actionType: r.actionType,
      actionValue: r.actionValue, maxBudgetCap: r.maxBudgetCap, cooldownHours: r.cooldownHours, notifyEmails: r.notifyEmails, entityType: "CAMPAIGN",
    },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.budget_rule.duplicated", entity: "rule", entityId: copy.id, before: { from: id } });
  revalidatePath(BM);
  return { ok: true };
}

export async function toggleBudgetRule(id: string, enabled: boolean): Promise<Ok | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const rule = await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId, entityType: "CAMPAIGN" } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  if (enabled && !rule.requireApproval && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can switch on a rule that acts without approval." };
  await db.automationRule.update({ where: { id }, data: { isEnabled: enabled } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: enabled ? "rule.enabled" : "rule.disabled", entity: "rule", entityId: id });
  revalidatePath(BM);
  return { ok: true };
}

export interface HistoryRow { id: string; entity: string; status: string; message: string | null; at: string }
export async function getBudgetRuleHistory(id: string): Promise<Ok<{ rows: HistoryRow[] }> | Fail> {
  const ctx = await requireOrgContext();
  const rule = await db.automationRule.findFirst({ where: { id, orgId: ctx.orgId }, select: { id: true } });
  if (!rule) return { ok: false, error: "That rule no longer exists." };
  const runs = await db.ruleRun.findMany({ where: { ruleId: id, status: { not: "EVALUATED_NO_MATCH" } }, orderBy: { createdAt: "desc" }, take: 30 });
  return { ok: true, rows: runs.map((r) => ({ id: r.id, entity: r.entityName ?? r.entityExtId, status: r.status, message: r.message, at: r.createdAt.toISOString() })) };
}

/* ---------------- Automated report (daily email) ---------------- */
export async function saveDailyReport(input: { enabled: boolean; recipients: string[] }): Promise<Ok | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const recipients = [...new Set(input.recipients.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (recipients.length > 10) return { ok: false, error: "You can add up to 10 email addresses." };
  if (recipients.some((e) => !EMAIL.test(e))) return { ok: false, error: "One of the email addresses does not look right." };
  if (input.enabled && recipients.length === 0) return { ok: false, error: "Add at least one email address to send the report to." };
  const members = await db.membership.findMany({ where: { orgId: ctx.orgId }, select: { user: { select: { email: true } } } });
  const own = new Set(members.map((m) => m.user.email.toLowerCase()));
  if (recipients.some((e) => !own.has(e)) && !hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an Admin can send reports outside your team." };

  let def = await db.reportDefinition.findFirst({ where: { orgId: ctx.orgId, kind: "DSR", name: DAILY_REPORT_NAME } });
  if (!def) def = await db.reportDefinition.create({ data: { orgId: ctx.orgId, kind: "DSR", name: DAILY_REPORT_NAME, config: { automation: "daily-campaign" } } });
  const sched = await db.reportSchedule.findFirst({ where: { reportId: def.id } });
  const data = { cron: "0 9 * * *", formats: ["PDF" as const], recipients, isEnabled: input.enabled };
  if (sched) await db.reportSchedule.update({ where: { id: sched.id }, data });
  else await db.reportSchedule.create({ data: { ...data, reportId: def.id } });
  await saveExtras(ctx.orgId, { dailyReport: { enabled: input.enabled, recipients } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.daily_report.updated", entity: "ReportSchedule", entityId: def.id, after: { enabled: input.enabled, recipientCount: recipients.length } });
  revalidatePath(BM);
  return { ok: true };
}

/* ---------------- WhatsApp (settings only) ---------------- */
export async function saveWhatsapp(input: { enabled: boolean; numbers: string; dailyReport: boolean; ownershipGroup: string }): Promise<Ok<{ numbers: string[] }> | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const p = parseWhatsappNumbers(input.numbers);
  if (p.invalid.length) return { ok: false, error: `These do not look like Indian mobile numbers: ${p.invalid.join(", ")}.` };
  if (p.tooMany) return { ok: false, error: `You can add up to ${MAX_WHATSAPP_NUMBERS} numbers.` };
  if (input.enabled && p.numbers.length === 0) return { ok: false, error: "Add at least one mobile number." };
  const group = input.ownershipGroup.trim().slice(0, 80);
  const { before } = await saveExtras(ctx.orgId, { whatsapp: { enabled: input.enabled, numbers: p.numbers, dailyReport: input.dailyReport, ownershipGroup: group } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: "automation.whatsapp.updated", entity: "OrgSettings",
    before: { enabled: before.whatsapp.enabled, numberCount: before.whatsapp.numbers.length },
    after: { enabled: input.enabled, numberCount: p.numbers.length, dailyReport: input.dailyReport, ownershipGroup: group },
  });
  revalidatePath(BM);
  return { ok: true, numbers: p.numbers };
}

/* ---------------- Report currency ---------------- */
export async function saveReportCurrency(currency: string): Promise<Ok | Fail> {
  const g = await need("ADMIN");
  if (g.fail) return g.fail;
  const { ctx } = g;
  if (currency !== "INR" && currency !== "USD") return { ok: false, error: "That currency is not available yet." };
  const prev = (await db.orgSettings.findUnique({ where: { orgId: ctx.orgId } }))?.config as { reportCurrency?: string } | null;
  await updateOrgSettings(ctx.orgId, { reportCurrency: currency });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.report_currency.updated", entity: "OrgSettings", before: { currency: prev?.reportCurrency ?? "INR" }, after: { currency } });
  revalidatePath(BM);
  return { ok: true };
}

/* ---------------- Creative manager automation ---------------- */
async function syncManagedRule(orgId: string, kind: ManagedKind, enabled: boolean, autoApply: boolean, frequency: RunFrequency) {
  const def = MANAGED_RULES[kind];
  const data = {
    name: def.name, entityType: def.entityType, actionType: def.actionType,
    conditions: def.conditions as unknown as Prisma.InputJsonValue,
    scope: { level: "ADSET", entity: def.entityType } as Prisma.InputJsonValue,
    requireApproval: !autoApply, cooldownHours: cooldownForFrequency(frequency),
    isEnabled: enabled && ENGINE_EVALUATES_CREATIVE_AD_RULES,
  };
  const row = await db.automationRule.upsert({
    where: { orgId_managedKey: { orgId, managedKey: def.managedKey } },
    create: { ...data, orgId, managedKey: def.managedKey },
    update: data,
  });
  return row.id;
}

export async function setCreativeToggle(kind: ManagedKind, enabled: boolean): Promise<Ok<{ engineActive: boolean }> | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  if (!(kind in MANAGED_RULES)) return { ok: false, error: "Unknown setting." };
  const extras = await getExtras(ctx.orgId);
  if (kind === "stopLossAds") await saveExtras(ctx.orgId, { creative: { ...extras.creative, stopLossAds: enabled } });
  else await updateOrgSettings(ctx.orgId, { creativeAutomation: { [kind]: enabled } });
  const ruleId = await syncManagedRule(ctx.orgId, kind, enabled, extras.creative.autoApply, extras.creative.frequency);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.creative_toggle", entity: "rule", entityId: ruleId, after: { kind, enabled, requireApproval: !extras.creative.autoApply } });
  revalidatePath(CM);
  return { ok: true, engineActive: ENGINE_EVALUATES_CREATIVE_AD_RULES };
}

export async function setRunFrequency(frequency: RunFrequency): Promise<Ok | Fail> {
  const g = await need("MARKETER");
  if (g.fail) return g.fail;
  const { ctx } = g;
  const extras = await getExtras(ctx.orgId);
  if (!["EVERY_DAY", "EVERY_2_DAYS", "WEEKLY"].includes(frequency)) return { ok: false, error: "Pick a valid frequency." };
  await saveExtras(ctx.orgId, { creative: { ...extras.creative, frequency } });
  await db.automationRule.updateMany({
    where: { orgId: ctx.orgId, managedKey: { in: Object.values(MANAGED_RULES).map((m) => m.managedKey) } },
    data: { cooldownHours: cooldownForFrequency(frequency) },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.run_frequency.updated", entity: "OrgSettings", before: { frequency: extras.creative.frequency }, after: { frequency } });
  revalidatePath(CM);
  return { ok: true };
}

/** Allow the managed creative/ad rules to act without asking. Admin only; typed confirmation to switch on. */
export async function setAutoApply(enabled: boolean, confirmText?: string): Promise<Ok | Fail> {
  const g = await need("ADMIN");
  if (g.fail) return g.fail;
  const { ctx } = g;
  if (enabled && confirmText?.trim().toUpperCase() !== "NO APPROVAL") return { ok: false, error: 'Type "NO APPROVAL" to confirm.' };
  const extras = await getExtras(ctx.orgId);
  await saveExtras(ctx.orgId, { creative: { ...extras.creative, autoApply: enabled } });
  await db.automationRule.updateMany({
    where: { orgId: ctx.orgId, managedKey: { in: Object.values(MANAGED_RULES).map((m) => m.managedKey) } },
    data: { requireApproval: !enabled },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "automation.auto_apply.updated", entity: "OrgSettings", before: { autoApply: extras.creative.autoApply }, after: { autoApply: enabled } });
  revalidatePath(CM);
  return { ok: true };
}
