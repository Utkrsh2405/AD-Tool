/** Pure rule logic. No db / network imports so it can be unit-tested. */

export type RuleMetric = "spend" | "roas" | "cpa" | "ctr" | "impressions" | "purchases" | "frequency";
export type RuleOp = ">" | "<" | ">=" | "<=";

export interface RuleCondition {
  metric: RuleMetric;
  op: RuleOp;
  value: number;
  /** "1d" | "3d" | "7d" (any "Nd"); "consecutive_3d" or consecutive:true = every one of the N days must pass. */
  window: string;
  consecutive?: boolean;
}

export interface DayMetrics {
  date: string; // YYYY-MM-DD
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
  frequency: number | null;
}

export const MAX_AUTO_BUDGET_INCREASE_PCT = 50;
export const DEFAULT_MAX_DAILY_BUDGET_INR = 100000;
export const MAX_WINDOW_DAYS = 30;

export function parseWindow(w: string, consecutiveFlag = false): { days: number; consecutive: boolean } | null {
  const m = /^(consecutive_)?(\d{1,2})d$/.exec(w.trim().toLowerCase());
  if (!m) return null;
  const days = Number(m[2]);
  if (days < 1 || days > MAX_WINDOW_DAYS) return null;
  return { days, consecutive: Boolean(m[1]) || consecutiveFlag };
}

/** Add n days to a YYYY-MM-DD string (UTC arithmetic, no timezone drift). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The N complete days before `today` (today is partial, so excluded), oldest first. Missing days yield zero rows. */
export function windowDays(rows: DayMetrics[], today: string, n: number): DayMetrics[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const out: DayMetrics[] = [];
  for (let i = n; i >= 1; i--) {
    const date = addDays(today, -i);
    out.push(byDate.get(date) ?? { date, spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, frequency: null });
  }
  return out;
}

/** Aggregate metric over days; null when undefined (e.g. ROAS with zero spend). */
export function metricValue(metric: RuleMetric, days: DayMetrics[]): number | null {
  const sum = (f: (d: DayMetrics) => number) => days.reduce((a, d) => a + f(d), 0);
  const spend = sum((d) => d.spend);
  switch (metric) {
    case "spend": return spend;
    case "impressions": return sum((d) => d.impressions);
    case "purchases": return sum((d) => d.purchases);
    case "roas": return spend > 0 ? sum((d) => d.purchaseValue) / spend : null;
    case "cpa": { const p = sum((d) => d.purchases); return p > 0 ? spend / p : null; }
    case "ctr": { const i = sum((d) => d.impressions); return i > 0 ? (sum((d) => d.clicks) / i) * 100 : null; }
    case "frequency": {
      const w = days.filter((d) => d.frequency != null && d.impressions > 0);
      const imp = w.reduce((a, d) => a + d.impressions, 0);
      return imp > 0 ? w.reduce((a, d) => a + (d.frequency ?? 0) * d.impressions, 0) / imp : null;
    }
  }
}

export function compare(v: number, op: RuleOp, target: number): boolean {
  switch (op) {
    case ">": return v > target;
    case "<": return v < target;
    case ">=": return v >= target;
    case "<=": return v <= target;
  }
}

export interface ConditionResult { condition: RuleCondition; pass: boolean; value: number | null; perDay?: (number | null)[] }

export function evaluateCondition(c: RuleCondition, rows: DayMetrics[], today: string): ConditionResult {
  const w = parseWindow(c.window, c.consecutive);
  if (!w) return { condition: c, pass: false, value: null };
  const days = windowDays(rows, today, w.days);
  if (w.consecutive) {
    const perDay = days.map((d) => metricValue(c.metric, [d]));
    const pass = perDay.every((v) => v != null && compare(v, c.op, c.value));
    return { condition: c, pass, value: metricValue(c.metric, days), perDay };
  }
  const value = metricValue(c.metric, days);
  return { condition: c, pass: value != null && compare(value, c.op, c.value), value };
}

/** All conditions must pass (AND). Empty list never matches (safety). */
export function evaluateConditions(cs: RuleCondition[], rows: DayMetrics[], today: string): { pass: boolean; results: ConditionResult[] } {
  if (cs.length === 0) return { pass: false, results: [] };
  const results = cs.map((c) => evaluateCondition(c, rows, today));
  return { pass: results.every((r) => r.pass), results };
}

/** Min-data guard: total spend over the longest window must reach minSpend. */
export function hasEnoughData(cs: RuleCondition[], rows: DayMetrics[], today: string, minSpend: number): boolean {
  const longest = Math.max(1, ...cs.map((c) => parseWindow(c.window, c.consecutive)?.days ?? 1));
  const spend = windowDays(rows, today, longest).reduce((a, d) => a + d.spend, 0);
  return spend >= minSpend;
}

export function inCooldown(lastActionAt: Date | null | undefined, cooldownHours: number, now: Date): boolean {
  if (!lastActionAt) return false;
  return now.getTime() - lastActionAt.getTime() < cooldownHours * 3_600_000;
}

export type BudgetDecision =
  | { ok: true; newBudget: number; clamped: boolean }
  | { ok: false; reason: string };

export function decideBudget(args: {
  actionType: "BUDGET_INCREASE_PCT" | "BUDGET_DECREASE_PCT" | "SET_BUDGET";
  actionValue: number | null;
  current: number | null;
  maxBudgetCap?: number | null;
  /** Floor for decreases: a rule never lowers a budget below this. */
  minBudget?: number | null;
  hardCap?: number;
}): BudgetDecision {
  const { actionType, actionValue, current, maxBudgetCap, minBudget } = args;
  const hardCap = args.hardCap ?? DEFAULT_MAX_DAILY_BUDGET_INR;
  if (actionValue == null || !Number.isFinite(actionValue) || actionValue <= 0) return { ok: false, reason: "The rule has no valid amount." };
  if (current == null || current <= 0) return { ok: false, reason: "No budget on this item (it may be set at campaign level)." };
  let target: number;
  if (actionType === "BUDGET_INCREASE_PCT") target = current * (1 + actionValue / 100);
  else if (actionType === "BUDGET_DECREASE_PCT") {
    if (actionValue >= 100) return { ok: false, reason: "Cannot lower a budget by 100% or more." };
    target = current * (1 - actionValue / 100);
  } else target = actionValue;

  const isIncrease = target > current;
  const incPct = ((target - current) / current) * 100;
  if (isIncrease && incPct > MAX_AUTO_BUDGET_INCREASE_PCT && !(maxBudgetCap && maxBudgetCap > 0)) {
    return { ok: false, reason: `Raises above ${MAX_AUTO_BUDGET_INCREASE_PCT}% need a maximum daily budget on the rule.` };
  }
  let clamped = false;
  const cap = Math.min(hardCap, maxBudgetCap && maxBudgetCap > 0 ? maxBudgetCap : hardCap);
  if (isIncrease && target > cap) { target = cap; clamped = true; }
  if (!isIncrease && minBudget && minBudget > 0 && target < minBudget) { target = minBudget; clamped = true; }
  target = Math.round(target * 100) / 100;
  if (!isIncrease && target >= current && actionType !== "SET_BUDGET") return { ok: false, reason: "Already at the minimum daily budget." };
  if (isIncrease && target <= current) return { ok: false, reason: "Already at the maximum daily budget." };
  if (!isIncrease && target < 1) return { ok: false, reason: "Budget would drop below 1 rupee." };
  if (target === current) return { ok: false, reason: "Budget would not change." };
  return { ok: true, newBudget: target, clamped };
}

/** Parse stored JSON conditions defensively. */
export function parseConditions(raw: unknown): RuleCondition[] {
  if (!Array.isArray(raw)) return [];
  const metrics = ["spend", "roas", "cpa", "ctr", "impressions", "purchases", "frequency"];
  const out: RuleCondition[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.metric !== "string" || !metrics.includes(o.metric)) continue;
    if (![">", "<", ">=", "<="].includes(o.op as string)) continue;
    if (typeof o.value !== "number" || !Number.isFinite(o.value)) continue;
    const window = typeof o.window === "string" ? o.window : "3d";
    if (!parseWindow(window)) continue;
    out.push({ metric: o.metric as RuleMetric, op: o.op as RuleOp, value: o.value, window, consecutive: o.consecutive === true });
  }
  return out;
}

export interface RuleScope { level: "CAMPAIGN" | "ADSET"; categories?: string[]; nameContains?: string; minSpend?: number; minBudget?: number }

export function parseScope(raw: unknown): RuleScope {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    level: o.level === "CAMPAIGN" ? "CAMPAIGN" : "ADSET",
    categories: Array.isArray(o.categories) ? o.categories.filter((x): x is string => typeof x === "string") : undefined,
    nameContains: typeof o.nameContains === "string" && o.nameContains.trim() ? o.nameContains.trim() : undefined,
    minSpend: typeof o.minSpend === "number" && o.minSpend >= 0 ? o.minSpend : undefined,
    minBudget: typeof o.minBudget === "number" && o.minBudget > 0 ? o.minBudget : undefined,
  };
}
