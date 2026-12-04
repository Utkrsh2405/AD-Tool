"use server";

import { MembershipRole, RuleAction } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspaceRole } from "@/lib/authorization";
import { requiresBudgetChange, ruleDefinitionSchema } from "@/lib/automation/rules";
import { runAutomationRule } from "@/lib/automation/run";
import { prisma } from "@/lib/prisma";
import { formWorkspaceId, noticeRedirect } from "@/lib/workspace-context";

const PATH = "/rules";

function optionalNumber(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  return Number(value);
}

export async function createRuleAction(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);

  const name = z.string().trim().min(2).max(80).safeParse(formData.get("name"));
  const action = z.nativeEnum(RuleAction).safeParse(formData.get("action"));
  if (!name.success || !action.success) {
    noticeRedirect(PATH, workspaceId, { error: "Enter a rule name (2–80 characters) and choose an action." });
  }

  const conditions = [0, 1, 2].flatMap((index) => {
    const metric = formData.get(`metric${index}`);
    const value = optionalNumber(formData.get(`value${index}`));
    if (typeof metric !== "string" || !metric || value === undefined) return [];
    return [{ metric, operator: formData.get(`operator${index}`), value }];
  });

  const definition = ruleDefinitionSchema.safeParse({
    scope: {
      platform: formData.get("platform") ?? "ALL",
      category: formData.get("category") ?? "ALL",
      nameContains: formData.get("nameContains") ?? "",
    },
    conditions,
    lookbackDays: optionalNumber(formData.get("lookbackDays")),
    consecutiveDays: optionalNumber(formData.get("consecutiveDays")) ?? 1,
    budgetChangePercent: requiresBudgetChange(action.data) ? optionalNumber(formData.get("budgetChangePercent")) : undefined,
    budgetLimit: requiresBudgetChange(action.data) ? optionalNumber(formData.get("budgetLimit")) : undefined,
    cooldownHours: optionalNumber(formData.get("cooldownHours")) ?? 24,
    dryRun: formData.get("dryRun") === "on",
  });
  if (!definition.success) {
    const issue = definition.error.issues[0];
    noticeRedirect(PATH, workspaceId, {
      error: `Rule is invalid: ${issue?.path.join(".") || "definition"} – ${issue?.message ?? "check the fields"}.`,
    });
  }
  if (requiresBudgetChange(action.data) && !definition.data.budgetChangePercent) {
    noticeRedirect(PATH, workspaceId, { error: "Budget rules need a change percentage." });
  }

  await prisma.automationRule.create({
    data: {
      workspaceId,
      name: name.data,
      action: action.data,
      enabled: formData.get("enabled") === "on",
      definition: definition.data,
    },
  });
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `Rule "${name.data}" saved.` });
}

async function loadRule(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const ruleId = formData.get("ruleId");
  const rule = typeof ruleId === "string"
    ? await prisma.automationRule.findFirst({
      where: { id: ruleId, workspaceId },
      select: { id: true, workspaceId: true, name: true, enabled: true, action: true, definition: true },
    })
    : null;
  if (!rule) noticeRedirect(PATH, workspaceId, { error: "Rule not found." });
  return { workspaceId, rule };
}

export async function toggleRuleAction(formData: FormData) {
  const { workspaceId, rule } = await loadRule(formData);
  await prisma.automationRule.update({ where: { id: rule.id }, data: { enabled: !rule.enabled } });
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `Rule "${rule.name}" ${rule.enabled ? "disabled" : "enabled"}.` });
}

export async function deleteRuleAction(formData: FormData) {
  const { workspaceId, rule } = await loadRule(formData);
  await prisma.automationRule.delete({ where: { id: rule.id } });
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `Rule "${rule.name}" deleted.` });
}

export async function runRuleNowAction(formData: FormData) {
  const { workspaceId, rule } = await loadRule(formData);
  let summary;
  try {
    summary = await runAutomationRule(rule);
  } catch (error) {
    noticeRedirect(PATH, workspaceId, {
      error: error instanceof Error ? `Rule run failed: ${error.message.slice(0, 200)}` : "Rule run failed.",
    });
  }
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, {
    success: `"${rule.name}" evaluated: ${summary.matched} matched, ${summary.actioned} actioned, ${summary.skipped} skipped, ${summary.failed} failed.`,
  });
}
