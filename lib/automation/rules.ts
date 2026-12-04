import { CampaignCategory, RuleAction } from "@prisma/client";
import { z } from "zod";

export const ruleMetrics = {
  spend: "Spend",
  roas: "Platform ROAS",
  cpa: "Cost per conversion",
  cpc: "Cost per click",
  ctr: "CTR (%)",
  conversions: "Conversions",
  clicks: "Clicks",
  impressions: "Impressions",
} as const;
export type RuleMetric = keyof typeof ruleMetrics;

export const ruleOperators = { gt: ">", gte: "≥", lt: "<", lte: "≤" } as const;
export type RuleOperator = keyof typeof ruleOperators;

const conditionSchema = z.object({
  metric: z.enum(Object.keys(ruleMetrics) as [RuleMetric, ...RuleMetric[]]),
  operator: z.enum(Object.keys(ruleOperators) as [RuleOperator, ...RuleOperator[]]),
  value: z.number().finite().min(0),
});
export type RuleCondition = z.infer<typeof conditionSchema>;

export const ruleDefinitionSchema = z.object({
  scope: z.object({
    platform: z.enum(["ALL", "META", "GOOGLE_ADS"]).default("ALL"),
    category: z.union([z.literal("ALL"), z.nativeEnum(CampaignCategory)]).default("ALL"),
    nameContains: z.string().trim().max(120).default(""),
  }),
  conditions: z.array(conditionSchema).min(1).max(5),
  lookbackDays: z.number().int().min(1).max(90),
  consecutiveDays: z.number().int().min(1).max(30).default(1),
  budgetChangePercent: z.number().min(1).max(100).optional(),
  budgetLimit: z.number().positive().optional(),
  cooldownHours: z.number().int().min(1).max(720).default(24),
  dryRun: z.boolean().default(true),
}).refine((definition) => definition.consecutiveDays <= definition.lookbackDays, {
  message: "Consecutive days cannot exceed the lookback window.",
});
export type RuleDefinition = z.infer<typeof ruleDefinitionSchema>;

export function requiresBudgetChange(action: RuleAction) {
  return action === RuleAction.INCREASE_BUDGET || action === RuleAction.DECREASE_BUDGET;
}

export type DailyPerformance = {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
};

export type MetricSnapshot = Record<RuleMetric, number | null>;

export function computeMetrics(rows: DailyPerformance[]): MetricSnapshot {
  const total = rows.reduce(
    (sum, row) => ({
      spend: sum.spend + row.spend,
      impressions: sum.impressions + row.impressions,
      clicks: sum.clicks + row.clicks,
      conversions: sum.conversions + row.conversions,
      conversionValue: sum.conversionValue + row.conversionValue,
    }),
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 },
  );
  return {
    spend: total.spend,
    impressions: total.impressions,
    clicks: total.clicks,
    conversions: total.conversions,
    roas: total.spend ? total.conversionValue / total.spend : null,
    cpa: total.conversions ? total.spend / total.conversions : null,
    cpc: total.clicks ? total.spend / total.clicks : null,
    ctr: total.impressions ? (total.clicks / total.impressions) * 100 : null,
  };
}

function conditionHolds(condition: RuleCondition, metrics: MetricSnapshot) {
  const value = metrics[condition.metric];
  // Ratios without a denominator (e.g. CPA with zero conversions) never satisfy a condition.
  if (value === null) return false;
  switch (condition.operator) {
    case "gt": return value > condition.value;
    case "gte": return value >= condition.value;
    case "lt": return value < condition.value;
    case "lte": return value <= condition.value;
  }
}

export function conditionsHold(conditions: RuleCondition[], metrics: MetricSnapshot) {
  return conditions.every((condition) => conditionHolds(condition, metrics));
}

export function dayKeys(endExclusive: Date, days: number) {
  return Array.from({ length: days }, (_, index) =>
    new Date(endExclusive.getTime() - (days - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

/**
 * A campaign matches when the conditions hold for the whole lookback window and,
 * when consecutiveDays > 1, for each of the most recent consecutive days individually.
 * Every day in the window must have synced data, so missing rows are never read as zero activity.
 */
export function evaluateCampaignRule(
  rows: DailyPerformance[],
  definition: Pick<RuleDefinition, "conditions" | "lookbackDays" | "consecutiveDays">,
  endExclusive: Date,
) {
  const windowDays = new Set(dayKeys(endExclusive, definition.lookbackDays));
  const windowRows = rows.filter((row) => windowDays.has(row.date));
  const metrics = computeMetrics(windowRows);
  const complete = new Set(windowRows.map((row) => row.date)).size === windowDays.size;
  let matched = complete && conditionsHold(definition.conditions, metrics);
  if (matched && definition.consecutiveDays > 1) {
    matched = dayKeys(endExclusive, definition.consecutiveDays).every((day) =>
      conditionsHold(definition.conditions, computeMetrics(windowRows.filter((row) => row.date === day))),
    );
  }
  return { matched, metrics };
}

export function describeRule(definition: RuleDefinition) {
  const conditions = definition.conditions
    .map((condition) => `${ruleMetrics[condition.metric]} ${ruleOperators[condition.operator]} ${condition.value}`)
    .join(" and ");
  const consecutive = definition.consecutiveDays > 1
    ? `, each of the last ${definition.consecutiveDays} days`
    : "";
  return `${conditions} over the last ${definition.lookbackDays} day${definition.lookbackDays === 1 ? "" : "s"}${consecutive}`;
}
