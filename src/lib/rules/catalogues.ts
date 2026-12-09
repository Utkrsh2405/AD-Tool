/** Metric and condition catalogues per rule entity type. Pure data: safe on server and client. */
export type RuleEntityType = "PRODUCT" | "CAMPAIGN" | "CREATIVE" | "AD";
export type MetricUnit = "inr" | "percent" | "ratio" | "count" | "days";
export type Operator = "gt" | "gte" | "lt" | "lte" | "eq" | "neq";

export interface MetricDef {
  key: string;
  label: string;
  help: string;
  unit: MetricUnit;
  /** Lookback windows (days) that make sense; empty for point-in-time metrics such as stock. */
  windows: number[];
}

export const OPERATORS: { key: Operator; label: string }[] = [
  { key: "gt", label: "is more than" },
  { key: "gte", label: "is at least" },
  { key: "lt", label: "is less than" },
  { key: "lte", label: "is at most" },
  { key: "eq", label: "is exactly" },
  { key: "neq", label: "is not" },
];

const W = [1, 3, 7, 14, 30];

const PRODUCT: MetricDef[] = [
  { key: "spend", label: "Ad spend", help: "Money spent advertising this product.", unit: "inr", windows: W },
  { key: "roas", label: "ROAS", help: "Revenue earned for every rupee of ad spend.", unit: "ratio", windows: W },
  { key: "revenue", label: "Revenue", help: "Sales value attributed to this product.", unit: "inr", windows: W },
  { key: "orders", label: "Orders", help: "Number of orders containing this product.", unit: "count", windows: W },
  { key: "stock", label: "Stock left", help: "Units currently available in your store.", unit: "count", windows: [] },
];

const CAMPAIGN: MetricDef[] = [
  { key: "spend", label: "Ad spend", help: "Money spent by this campaign.", unit: "inr", windows: W },
  { key: "roas", label: "ROAS", help: "Revenue per rupee of spend.", unit: "ratio", windows: W },
  { key: "revenue", label: "Revenue", help: "Sales attributed to this campaign.", unit: "inr", windows: W },
  { key: "orders", label: "Orders", help: "Purchases attributed to this campaign.", unit: "count", windows: W },
  { key: "cpa", label: "Cost per order", help: "Spend divided by orders.", unit: "inr", windows: W },
  { key: "ctr", label: "Click rate", help: "Share of views that became clicks.", unit: "percent", windows: W },
  { key: "frequency", label: "Frequency", help: "Average times one person saw your ads.", unit: "ratio", windows: [7, 14, 30] },
];

const CREATIVE: MetricDef[] = [
  { key: "spend", label: "Ad spend", help: "Money spent on this creative.", unit: "inr", windows: W },
  { key: "roas", label: "ROAS", help: "Revenue per rupee of spend.", unit: "ratio", windows: W },
  { key: "ctr", label: "Click rate", help: "Share of views that became clicks.", unit: "percent", windows: W },
  { key: "hookRate", label: "Hook rate", help: "Share of viewers who watched past the first 3 seconds.", unit: "percent", windows: W },
  { key: "frequency", label: "Frequency", help: "Average times one person saw this creative.", unit: "ratio", windows: [7, 14, 30] },
  { key: "ageDays", label: "Creative age", help: "Days since this creative first ran.", unit: "days", windows: [] },
];

const AD: MetricDef[] = [
  { key: "spend", label: "Ad spend", help: "Money spent on this ad.", unit: "inr", windows: W },
  { key: "roas", label: "ROAS", help: "Revenue per rupee of spend.", unit: "ratio", windows: W },
  { key: "orders", label: "Orders", help: "Purchases attributed to this ad.", unit: "count", windows: W },
  { key: "cpa", label: "Cost per order", help: "Spend divided by orders.", unit: "inr", windows: W },
  { key: "ctr", label: "Click rate", help: "Share of views that became clicks.", unit: "percent", windows: W },
  { key: "linkedStock", label: "Stock of advertised product", help: "Units left of the product this ad promotes.", unit: "count", windows: [] },
];

export const METRIC_CATALOGUE: Record<RuleEntityType, MetricDef[]> = { PRODUCT, CAMPAIGN, CREATIVE, AD };

export const ENTITY_LABELS: Record<RuleEntityType, { singular: string; plural: string }> = {
  PRODUCT: { singular: "product", plural: "products" },
  CAMPAIGN: { singular: "campaign", plural: "campaigns" },
  CREATIVE: { singular: "creative", plural: "creatives" },
  AD: { singular: "ad", plural: "ads" },
};

export function getMetrics(entity: RuleEntityType): MetricDef[] {
  return METRIC_CATALOGUE[entity];
}
export function getMetric(entity: RuleEntityType, key: string): MetricDef | undefined {
  return METRIC_CATALOGUE[entity].find((m) => m.key === key);
}
export function operatorLabel(op: Operator): string {
  return OPERATORS.find((o) => o.key === op)?.label ?? op;
}

export interface Condition {
  metric: string;
  op: Operator;
  value: number;
  windowDays?: number;
}

/** Returns a list of plain-English problems; empty when the condition is valid for the entity. */
export function validateCondition(entity: RuleEntityType, c: Condition): string[] {
  const m = getMetric(entity, c.metric);
  if (!m) return [`"${c.metric}" is not available for ${ENTITY_LABELS[entity].plural}.`];
  const errs: string[] = [];
  if (!OPERATORS.some((o) => o.key === c.op)) errs.push("Pick a comparison.");
  if (!Number.isFinite(c.value)) errs.push("Enter a number.");
  else if (c.value < 0) errs.push("The number cannot be negative.");
  if (m.windows.length === 0 && c.windowDays != null) errs.push(`${m.label} is a current value and has no time window.`);
  if (m.windows.length > 0 && c.windowDays != null && !m.windows.includes(c.windowDays))
    errs.push(`${m.label} can look back ${m.windows.join(", ")} days.`);
  return errs;
}

/** Plain-English sentence for a condition, e.g. "ROAS in the last 7 days is less than 1.5". */
export function describeCondition(entity: RuleEntityType, c: Condition): string {
  const m = getMetric(entity, c.metric);
  const label = m?.label ?? c.metric;
  const win = c.windowDays ? ` in the last ${c.windowDays} day${c.windowDays === 1 ? "" : "s"}` : "";
  return `${label}${win} ${operatorLabel(c.op)} ${c.value}`;
}
