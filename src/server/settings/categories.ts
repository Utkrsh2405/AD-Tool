"use server";
import { revalidatePath } from "next/cache";
import type { Platform, SpendCategory } from "@prisma/client";
import { db } from "@/server/db";
import { recategorizeCampaigns } from "@/server/analytics";
import { buildSafeRegex, MAX_RULES } from "@/server/safe-regex";
import { fail, guard, NO_PERMISSION, type ActionResult } from "./common";

const CATS: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION"];
const PLATFORMS: (Platform | null)[] = [null, "META", "GOOGLE"];

async function recat(orgId: string, what: string): Promise<ActionResult<{ updated: number }>> {
  const { updated } = await recategorizeCampaigns(orgId);
  revalidatePath("/settings/data-filters");
  revalidatePath("/overview");
  return { ok: true, message: `${what}. Updated ${updated.toLocaleString("en-IN")} campaigns.`, updated };
}

export async function createCategoryRuleAction(input: {
  pattern: string;
  isRegex: boolean;
  category: SpendCategory;
  platform: Platform | null;
}): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const pattern = input.pattern.trim();
  if (!pattern || pattern.length > 200) return fail("Type the words to look for in campaign names.");
  if (!CATS.includes(input.category) || !PLATFORMS.includes(input.platform)) return fail("Invalid choice.");
  if (input.isRegex) {
    const b = buildSafeRegex(pattern);
    if (!b.ok) return fail(b.error);
  }
  if ((await db.spendCategoryRule.count({ where: { orgId: ctx.orgId } })) >= MAX_RULES) {
    return fail(`You can have up to ${MAX_RULES} rules. Delete one first.`);
  }
  // Goes before the catch-all (priority 999).
  const last = await db.spendCategoryRule.aggregate({
    where: { orgId: ctx.orgId, priority: { lt: 900 } },
    _max: { priority: true },
  });
  await db.spendCategoryRule.create({
    data: {
      orgId: ctx.orgId,
      pattern,
      isRegex: input.isRegex,
      category: input.category,
      platform: input.platform,
      priority: (last._max.priority ?? 0) + 10,
    },
  });
  return recat(ctx.orgId, "Rule added");
}

export async function toggleCategoryRuleAction(id: string, enabled: boolean): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.spendCategoryRule.updateMany({ where: { id, orgId: ctx.orgId }, data: { isEnabled: enabled } });
  if (!r.count) return fail("Rule not found.");
  return recat(ctx.orgId, enabled ? "Rule turned on" : "Rule turned off");
}

export async function deleteCategoryRuleAction(id: string): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.spendCategoryRule.deleteMany({ where: { id, orgId: ctx.orgId } });
  if (!r.count) return fail("Rule not found.");
  return recat(ctx.orgId, "Rule deleted");
}

/** Swap priority with the neighbouring rule (up = runs earlier). */
export async function moveCategoryRuleAction(id: string, dir: "up" | "down"): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const rules = await db.spendCategoryRule.findMany({
    where: { orgId: ctx.orgId },
    orderBy: [{ priority: "asc" }, { id: "asc" }],
    select: { id: true, priority: true },
  });
  const i = rules.findIndex((r) => r.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= rules.length) return fail("Can't move further.");
  const a = rules[i];
  const b = rules[j];
  // Equal priorities: separate them deterministically.
  const pa = a.priority === b.priority ? b.priority + (dir === "up" ? -1 : 1) : b.priority;
  await db.$transaction([
    db.spendCategoryRule.update({ where: { id: a.id }, data: { priority: pa } }),
    db.spendCategoryRule.update({ where: { id: b.id }, data: { priority: a.priority } }),
  ]);
  return recat(ctx.orgId, "Order changed");
}

export async function setCampaignBucketAction(campaignId: string, category: SpendCategory): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  if (!CATS.includes(category)) return fail("Invalid bucket.");
  const r = await db.campaign.updateMany({
    where: { id: campaignId, adAccount: { orgId: ctx.orgId } },
    data: { spendCategory: category, categorySource: "MANUAL" },
  });
  if (!r.count) return fail("Campaign not found.");
  revalidatePath("/settings/data-filters");
  revalidatePath("/overview");
  return { ok: true, message: "Bucket saved." };
}

export async function resetCampaignBucketAction(campaignId: string): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.campaign.updateMany({
    where: { id: campaignId, adAccount: { orgId: ctx.orgId } },
    data: { categorySource: "AUTO_NAME_RULE" },
  });
  if (!r.count) return fail("Campaign not found.");
  return recat(ctx.orgId, "Back to automatic");
}
