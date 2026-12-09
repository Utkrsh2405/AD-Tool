/** Idempotent starter rules for demo orgs and first-run setup. Server only; not a server action. */
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { ENTITY_TEMPLATES } from "@/lib/rules/entity-templates";
import { budgetPresets } from "./templates";

/**
 * Creates (once) the ready-made rules for an entity type, switched ON, asking for approval (safe default).
 * Uses managedKey "tpl:<key>" so calling it again never duplicates. Returns how many were created.
 */
export async function ensureTemplateRules(orgId: string, entityType: "PRODUCT" | "CREATIVE" | "AD", opts: { enabled?: boolean } = {}): Promise<number> {
  let created = 0;
  for (const t of ENTITY_TEMPLATES[entityType]) {
    const managedKey = `tpl:${t.key}`;
    const have = await db.automationRule.findFirst({ where: { orgId, managedKey }, select: { id: true } });
    if (have) continue;
    const d = t.draft;
    await db.automationRule.create({
      data: {
        orgId, managedKey, name: d.name, isEnabled: opts.enabled ?? true, requireApproval: true, platform: d.platform, entityType,
        conditions: d.conditions as unknown as Prisma.InputJsonValue, scope: { ...d.settings } as unknown as Prisma.InputJsonValue,
        actionType: d.actionType, cooldownHours: d.cooldownHours, notifyEmails: [],
        exemptions: [] as unknown as Prisma.InputJsonValue, exclusionCapPct: entityType === "PRODUCT" ? 20 : null,
      },
    });
    created++;
  }
  return created;
}

/** Campaign budget presets (raise 20% / lower 10%) as real rules, approval on. */
export async function ensureBudgetPresetRules(orgId: string, opts: { enabled?: boolean } = {}): Promise<number> {
  let created = 0;
  for (const t of budgetPresets()) {
    const managedKey = `tpl:${t.key}`;
    if (await db.automationRule.findFirst({ where: { orgId, managedKey }, select: { id: true } })) continue;
    const d = t.draft;
    await db.automationRule.create({
      data: {
        orgId, managedKey, name: d.name, isEnabled: opts.enabled ?? false, requireApproval: true, platform: d.platform, entityType: "CAMPAIGN",
        scope: d.scope as unknown as Prisma.InputJsonValue, conditions: d.conditions as unknown as Prisma.InputJsonValue, actionType: d.actionType,
        actionValue: d.actionValue, maxBudgetCap: d.maxBudgetCap, cooldownHours: d.cooldownHours, notifyEmails: [],
      },
    });
    created++;
  }
  return created;
}
