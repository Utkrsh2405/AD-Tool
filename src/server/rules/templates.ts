import type { RuleCondition, RuleScope } from "./conditions";

export type RuleActionKind = "PAUSE" | "ENABLE" | "BUDGET_INCREASE_PCT" | "BUDGET_DECREASE_PCT" | "SET_BUDGET" | "NOTIFY_ONLY";

export interface RuleDraft {
  name: string;
  platform: "META" | "GOOGLE" | null;
  scope: RuleScope;
  conditions: RuleCondition[];
  actionType: RuleActionKind;
  actionValue: number | null;
  maxBudgetCap: number | null;
  cooldownHours: number;
  notifyEmails: string[];
  requireApproval: boolean;
}

export interface RuleTemplate {
  key: string;
  title: string;
  description: string;
  draft: RuleDraft;
}

const base = (): Pick<RuleDraft, "platform" | "notifyEmails" | "requireApproval"> => ({ platform: null, notifyEmails: [], requireApproval: true });

export const RULE_TEMPLATES: RuleTemplate[] = [
  {
    key: "pause-losers",
    title: "Pause losers",
    description: "If an ad set spends over ₹2,000 in 3 days and returns less than ₹1.50 per ₹1 spent, pause it and tell me.",
    draft: {
      ...base(),
      name: "Pause losing ad sets",
      scope: { level: "ADSET", categories: ["PERFORMANCE"] },
      conditions: [
        { metric: "spend", op: ">", value: 2000, window: "3d" },
        { metric: "roas", op: "<", value: 1.5, window: "3d" },
      ],
      actionType: "PAUSE",
      actionValue: null,
      maxBudgetCap: null,
      cooldownHours: 72,
    },
  },
  {
    key: "scale-winners",
    title: "Scale winners",
    description: "If an ad set returns over ₹3 per ₹1 spent for 3 days in a row, raise its daily budget by 20%, never above your cap.",
    draft: {
      ...base(),
      name: "Scale winning ad sets",
      scope: { level: "ADSET", categories: ["PERFORMANCE"], minSpend: 1000 },
      conditions: [{ metric: "roas", op: ">", value: 3, window: "consecutive_3d" }],
      actionType: "BUDGET_INCREASE_PCT",
      actionValue: 20,
      maxBudgetCap: 10000,
      cooldownHours: 72,
    },
  },
  {
    key: "fatigue-alert",
    title: "Ad fatigue alert",
    description: "If people have seen an ad set more than 3.5 times on average over a week, send me a heads-up.",
    draft: {
      ...base(),
      name: "Ad fatigue heads-up",
      scope: { level: "ADSET" },
      conditions: [{ metric: "frequency", op: ">", value: 3.5, window: "7d" }],
      actionType: "NOTIFY_ONLY",
      actionValue: null,
      maxBudgetCap: null,
      cooldownHours: 168,
    },
  },
  ...budgetPresets(),
];

/**
 * Budget optimisation presets from the spec. Both sit inside the 50% auto-raise guard, carry a daily-budget
 * ceiling / floor, and ask for approval by default.
 */
export function budgetPresets(): RuleTemplate[] {
  return [
    {
      key: "budget-up-20",
      title: "Raise budget 20% when ROAS is strong",
      description: "If a campaign's 3-day ROAS is above 1.8x, raise its daily budget by 20%, never above your ceiling.",
      draft: {
        ...base(),
        name: "Raise budget 20% if 3-day ROAS is above 1.8x",
        scope: { level: "CAMPAIGN", categories: ["PERFORMANCE"], minSpend: 1000 },
        conditions: [{ metric: "roas", op: ">", value: 1.8, window: "3d" }],
        actionType: "BUDGET_INCREASE_PCT",
        actionValue: 20,
        maxBudgetCap: 10000,
        cooldownHours: 72,
      },
    },
    {
      key: "budget-down-10",
      title: "Lower budget 10% when ROAS is weak",
      description: "If a campaign's 3-day ROAS is below 1x, lower its daily budget by 10%, never below your floor.",
      draft: {
        ...base(),
        name: "Lower budget 10% if 3-day ROAS is below 1x",
        scope: { level: "CAMPAIGN", categories: ["PERFORMANCE"], minSpend: 1000, minBudget: 500 },
        conditions: [{ metric: "roas", op: "<", value: 1, window: "3d" }],
        actionType: "BUDGET_DECREASE_PCT",
        actionValue: 10,
        maxBudgetCap: null,
        cooldownHours: 72,
      },
    },
  ];
}
