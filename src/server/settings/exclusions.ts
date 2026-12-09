"use server";
import { revalidatePath } from "next/cache";
import type { ExclusionField, ExclusionOp } from "@prisma/client";
import { db } from "@/server/db";
import { previewExclusion, recomputeExclusions } from "@/server/analytics";
import { buildSafeRegex, MAX_RULES } from "@/server/safe-regex";
import { fail, guard, NO_PERMISSION, type ActionResult } from "./common";

const FIELDS: ExclusionField[] = ["ORDER_NOTE", "ORDER_TAG", "SALES_CHANNEL", "DISCOUNT_CODE", "PAYMENT_GATEWAY", "PAYMENT_MODE", "CUSTOMER_TAG", "SKU"];
const OPS: ExclusionOp[] = ["CONTAINS", "EQUALS", "STARTS_WITH", "REGEX"];

export interface RuleInput {
  name?: string;
  field: ExclusionField;
  op: ExclusionOp;
  value: string;
  isGlobal: boolean;
  viewIds: string[];
}

function validate(i: RuleInput): string | null {
  if (!FIELDS.includes(i.field)) return "Pick what to match on.";
  if (!OPS.includes(i.op)) return "Pick how to match.";
  if (!i.value.trim()) return "Type the value to look for.";
  if (i.value.length > 200) return "That value is too long.";
  if (i.op === "REGEX") {
    const b = buildSafeRegex(i.value);
    if (!b.ok) return b.error;
  }
  return null;
}

async function recompute(orgId: string, what: string): Promise<ActionResult<{ updated: number }>> {
  const { updated } = await recomputeExclusions(orgId);
  revalidatePath("/settings/data-filters");
  revalidatePath("/overview");
  return { ok: true, message: `${what}. Updated ${updated.toLocaleString("en-IN")} orders.`, updated };
}

export async function previewRuleAction(
  input: RuleInput,
): Promise<ActionResult<{ matchedOrders: number; matchedNetSales: number; sample: { name: string; note: string | null }[] }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const err = validate(input);
  if (err) return fail(err);
  const r = await previewExclusion(ctx.orgId, { field: input.field, op: input.op, value: input.value.trim() });
  return { ok: true, message: "Preview ready", ...r };
}

export async function createRuleAction(input: RuleInput): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const err = validate(input);
  if (err) return fail(err);
  if ((await db.exclusionRule.count({ where: { orgId: ctx.orgId } })) >= MAX_RULES) {
    return fail(`You can have up to ${MAX_RULES} rules. Delete one first.`);
  }
  let viewIds: string[] = [];
  if (!input.isGlobal) {
    const found = await db.dashboard.findMany({ where: { orgId: ctx.orgId, id: { in: input.viewIds } }, select: { id: true } });
    viewIds = found.map((d) => d.id);
  }
  await db.exclusionRule.create({
    data: {
      orgId: ctx.orgId,
      name: (input.name?.trim() || `${input.field} ${input.op} ${input.value}`).slice(0, 120),
      field: input.field,
      op: input.op,
      value: input.value.trim(),
      isGlobal: input.isGlobal,
      viewIds,
    },
  });
  return recompute(ctx.orgId, "Rule added");
}

export async function toggleRuleAction(id: string, enabled: boolean): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const res = await db.exclusionRule.updateMany({ where: { id, orgId: ctx.orgId }, data: { isEnabled: enabled } });
  if (res.count === 0) return fail("Rule not found.");
  return recompute(ctx.orgId, enabled ? "Rule turned on" : "Rule turned off");
}

export async function deleteRuleAction(id: string): Promise<ActionResult<{ updated: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const rule = await db.exclusionRule.findFirst({ where: { id, orgId: ctx.orgId }, select: { isSystemDefault: true } });
  if (!rule) return fail("Rule not found.");
  if (rule.isSystemDefault) return fail("Built-in rules can be turned off but not deleted.");
  await db.exclusionRule.deleteMany({ where: { id, orgId: ctx.orgId } });
  return recompute(ctx.orgId, "Rule deleted");
}
