export interface MetricTemplate {
  name: string;
  key: string;
  format: "number" | "percent" | "inr" | "multiplier";
  formula: string;
  variables: Record<string, number>;
  hint: string;
}

/** One-click starters. Variable names must exist in the metric registry (assumed: net_sales, ad_spend, performance_spend, ...). */
export const TEMPLATES: MetricTemplate[] = [
  {
    name: "POAS",
    key: "poas",
    format: "multiplier",
    formula: "(net_sales * gross_margin - ad_spend) / ad_spend",
    variables: { gross_margin: 0.55 },
    hint: "Profit you make for every rupee of ads",
  },
  {
    name: "True MER",
    key: "true_mer",
    format: "multiplier",
    formula: "net_sales / performance_spend",
    variables: {},
    hint: "Cleaned-up sales divided by performance ad spend",
  },
  {
    name: "Contribution margin after ads",
    key: "contribution_after_ads",
    format: "inr",
    formula: "net_sales * gross_margin - ad_spend",
    variables: { gross_margin: 0.55 },
    hint: "Money left after product cost and ads",
  },
  {
    name: "Net-of-RTO ROAS",
    key: "net_rto_roas",
    format: "multiplier",
    formula: "net_of_rto_sales / ad_spend",
    variables: {},
    hint: "ROAS after removing returned-to-origin orders",
  },
  {
    name: "Cost per new customer",
    key: "cost_per_new_customer",
    format: "inr",
    formula: "ad_spend / new_customers",
    variables: {},
    hint: "Ad spend for each first-time buyer",
  },
];
