/** Maps between the simple budget form and an AutomationRule row. Pure (type imports only). */
import type { Prisma } from "@prisma/client";
import type { BudgetRuleForm } from "./model";

export function formToRuleData(f: BudgetRuleForm) {
  const scope: Record<string, unknown> = { level: "CAMPAIGN", categories: f.categories };
  if (f.nameContains.trim()) scope.nameContains = f.nameContains.trim();
  // The engine reads scope.minBudget to enforce the floor.
  if (f.minBudget != null && f.minBudget > 0) scope.minBudget = f.minBudget;
  const increase = f.direction === "INCREASE";
  return {
    name: f.name.trim(),
    platform: f.platform,
    scope: scope as Prisma.InputJsonValue,
    conditions: [{ metric: "roas", op: f.roasOp, value: f.roasValue, window: `${f.windowDays}d` }] as Prisma.InputJsonValue,
    actionType: (increase ? "BUDGET_INCREASE_PCT" : "BUDGET_DECREASE_PCT") as "BUDGET_INCREASE_PCT" | "BUDGET_DECREASE_PCT",
    actionValue: f.changePct,
    maxBudgetCap: increase ? f.maxBudget : null,
    cooldownHours: 72,
    requireApproval: f.requireApproval,
    entityType: "CAMPAIGN" as const,
  };
}

export function ruleToForm(r: {
  name: string; platform: string | null; scope: unknown; conditions: unknown; actionType: string;
  actionValue: unknown; maxBudgetCap: unknown; requireApproval: boolean;
}): BudgetRuleForm {
  const s = (r.scope && typeof r.scope === "object" ? r.scope : {}) as Record<string, unknown>;
  const c0 = (Array.isArray(r.conditions) ? r.conditions[0] : null) as Record<string, unknown> | null;
  const days = Number(/^(?:consecutive_)?(\d+)d$/.exec(String(c0?.window ?? ""))?.[1] ?? 3);
  const cats = Array.isArray(s.categories) ? s.categories.filter((x): x is "PERFORMANCE" | "BRANDING" | "RETENTION" => x === "PERFORMANCE" || x === "BRANDING" || x === "RETENTION") : [];
  return {
    name: r.name,
    platform: r.platform === "META" || r.platform === "GOOGLE" ? r.platform : null,
    categories: cats,
    nameContains: typeof s.nameContains === "string" ? s.nameContains : "",
    direction: r.actionType === "BUDGET_DECREASE_PCT" ? "DECREASE" : "INCREASE",
    roasOp: c0?.op === "<" || c0?.op === "<=" ? "<" : ">",
    roasValue: Number(c0?.value ?? 3),
    windowDays: days,
    changePct: r.actionValue == null ? 20 : Number(r.actionValue),
    maxBudget: r.maxBudgetCap == null ? null : Number(r.maxBudgetCap),
    minBudget: typeof s.minBudget === "number" ? s.minBudget : typeof s.minBudgetFloor === "number" ? s.minBudgetFloor : null,
    requireApproval: r.requireApproval,
  };
}
