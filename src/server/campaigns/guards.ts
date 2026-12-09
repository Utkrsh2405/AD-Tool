/** Pure money-safety logic for live changes. No db imports so it is unit-testable. */
export const MAX_AUTO_BUDGET_INCREASE_PCT = 50;
export const DEFAULT_MAX_DAILY_BUDGET_INR = 100000;

export function maxDailyBudgetInr(raw: string | undefined = process.env.MAX_DAILY_BUDGET_INR): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_DAILY_BUDGET_INR;
}

/** Percentage increase from old to new. Null when there is no usable previous value. */
export function budgetIncreasePct(before: number | null | undefined, after: number): number | null {
  if (before == null || !Number.isFinite(before) || before <= 0) return null;
  return ((after - before) / before) * 100;
}

export function isLargeIncrease(before: number | null | undefined, after: number, thresholdPct = MAX_AUTO_BUDGET_INCREASE_PCT): boolean {
  const pct = budgetIncreasePct(before, after);
  return pct !== null && pct > thresholdPct;
}

export function exceedsCap(amount: number, cap = maxDailyBudgetInr()): boolean {
  return amount > cap;
}

/** Rupee amount must be a positive, finite number with at most 2 decimals. */
export function isValidMoney(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}

export type BudgetDecision =
  | { ok: true }
  | { ok: false; error: string }
  | { ok: false; needsConfirmation: { reason: string } };

export function checkBudgetChange(args: {
  before: number | null | undefined;
  after: number;
  confirmedLargeIncrease?: boolean;
  /** Automation callers: large increases are refused unless the rule has its own cap (and stays under it). */
  automated?: boolean;
  ruleMaxBudgetCap?: number | null;
  hardCap?: number;
}): BudgetDecision {
  const { before, after, confirmedLargeIncrease, automated, ruleMaxBudgetCap } = args;
  const hardCap = args.hardCap ?? maxDailyBudgetInr();
  if (!isValidMoney(after)) return { ok: false, error: "Enter a budget in rupees, like 1500 or 1500.50." };
  if (exceedsCap(after, hardCap)) {
    return { ok: false, error: `That is above the safety limit of ₹${hardCap.toLocaleString("en-IN")} per day for this workspace.` };
  }
  if (isLargeIncrease(before, after)) {
    const pct = Math.round(budgetIncreasePct(before, after) ?? 0);
    if (automated) {
      if (ruleMaxBudgetCap == null || !(ruleMaxBudgetCap > 0)) {
        return { ok: false, error: `Automatic increases above ${MAX_AUTO_BUDGET_INCREASE_PCT}% need a maximum budget cap on the rule.` };
      }
      if (after > ruleMaxBudgetCap) return { ok: false, error: "That would go above the rule's maximum budget cap." };
    } else if (!confirmedLargeIncrease) {
      return { ok: false, needsConfirmation: { reason: `This raises the budget by ${pct}%, which is more than ${MAX_AUTO_BUDGET_INCREASE_PCT}%. Please confirm.` } };
    }
  }
  return { ok: true };
}
