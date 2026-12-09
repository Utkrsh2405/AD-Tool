import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { getOrgSettings, mutateOrgConfig } from "@/server/org-settings";
import { BUDGET_PRESETS, automationExtrasSchema, managedKeyForPreset, parseExtras, type AutomationExtras, type BudgetRuleForm } from "./model";
import { formToRuleData } from "./budget-rule";

/**
 * Adapter over the rules engine. The engine's evaluator (src/server/rules/evaluate.ts) currently treats every enabled
 * rule as a CAMPAIGN/ADSET rule. Until it understands entityType CREATIVE/AD, managed creative/ad rules are stored
 * switched OFF so they can never be evaluated against campaigns. Flip this when the engine owner ships entity evaluators.
 */
export const ENGINE_EVALUATES_CREATIVE_AD_RULES = false;

export const DAILY_REPORT_NAME = "Daily campaign report";

function rawConfig(row: { config: unknown } | null): Record<string, unknown> {
  const c = row?.config;
  return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : {};
}

/** Extras live under OrgSettings.config.automation (same namespacing approach as campaignManager). */
export async function getExtras(orgId: string): Promise<AutomationExtras> {
  const row = await db.orgSettings.findUnique({ where: { orgId } });
  return parseExtras(rawConfig(row).automation);
}

export async function saveExtras(orgId: string, patch: Partial<AutomationExtras>): Promise<{ before: AutomationExtras; after: AutomationExtras }> {
  return mutateOrgConfig(orgId, (raw) => {
    const before = parseExtras(raw.automation);
    const after = automationExtrasSchema.parse({ ...before, ...patch });
    return { config: { ...raw, automation: after }, result: { before, after } };
  });
}

export { getOrgSettings };

/** Demo orgs get the two budget presets once (on, asking for approval) so the tab is not empty. Idempotent. */
export async function ensureDemoSeed(orgId: string): Promise<void> {
  const extras = await getExtras(orgId);
  if (extras.seeded) return;
  if (!(await orgHasDemoData(orgId))) return;
  for (const p of BUDGET_PRESETS) {
    const key = managedKeyForPreset(p.key);
    const exists = await db.automationRule.findFirst({ where: { orgId, managedKey: key } });
    if (exists) continue;
    await db.automationRule.create({ data: { ...formToRuleData(p.form), orgId, managedKey: key, isEnabled: true } });
  }
  await saveExtras(orgId, { seeded: true });
}

export type { BudgetRuleForm };
