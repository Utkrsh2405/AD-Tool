import type { MetricDef, MetricFormat } from "./types";

type G = MetricDef["group"];
function mk(key: string, label: string, format: MetricFormat, group: G, description: string, higherIsBetter: boolean, derived: boolean): MetricDef {
  return { key, label, format, group, description, higherIsBetter, derived };
}
const S = (k: string, l: string, f: MetricFormat, g: G, d: string, hib = true) => mk(k, l, f, g, d, hib, false);
const D = (k: string, l: string, f: MetricFormat, g: G, d: string, hib = true) => mk(k, l, f, g, d, hib, true);

export const METRICS: MetricDef[] = [
  S("gross_sales", "Gross sales", "inr", "sales", "Product value before discounts and returns."),
  S("discounts", "Discounts", "inr", "sales", "Discount value given on orders.", false),
  S("refunds", "Returns & refunds", "inr", "sales", "Value refunded to customers.", false),
  S("net_sales", "Net sales", "inr", "sales", "Gross sales minus discounts and returns (GST added if GST view is on)."),
  S("orders", "Orders", "number", "sales", "Number of orders."),
  D("aov", "Avg. order value", "inr", "sales", "Net sales divided by orders."),
  S("units", "Units sold", "number", "sales", "Items sold."),
  S("new_customers", "New-customer orders", "number", "customers", "Orders from first-time customers."),
  D("returning_customers", "Returning-customer orders", "number", "customers", "Orders from repeat customers."),
  D("new_customer_pct", "New customers %", "percent", "customers", "Share of orders from first-time customers."),
  S("tax_gst", "GST collected", "inr", "sales", "GST charged on orders."),
  S("shipping", "Shipping charged", "inr", "sales", "Shipping fees charged."),
  S("cogs", "Cost of goods", "inr", "sales", "Product cost for items sold (needs cost set in Shopify).", false),
  D("gross_profit", "Gross profit", "inr", "sales", "Net sales minus cost of goods."),
  D("gross_margin", "Gross margin", "percent", "sales", "Gross profit as a share of net sales."),

  S("meta_spend", "Meta spend", "inr", "spend", "Spend on Meta.", false),
  S("google_spend", "Google spend", "inr", "spend", "Spend on Google.", false),
  S("ad_spend", "Ad spend", "inr", "spend", "Total spend for selected channels and categories.", false),
  // Catalog ad spend = spend on ads tied to individual products (Meta catalog/dynamic ads, Google Shopping/PMax product rows),
  // i.e. the sum of ProductInsightDaily.spend. Computed by src/server/analytics/dashboard-widgets.ts (not by the overview engine).
  S("catalog_spend", "Catalog ad spend", "inr", "spend", "Spend on catalog (product-level) ads on Meta and Google.", false),
  S("performance_spend", "Performance spend", "inr", "spend", "Spend on performance campaigns.", false),
  S("branding_spend", "Branding spend", "inr", "spend", "Spend on branding campaigns.", false),
  S("retention_spend", "Retention spend", "inr", "spend", "Spend on retention campaigns.", false),
  S("impressions", "Impressions", "number", "spend", "Times ads were shown."),
  S("clicks", "Clicks", "number", "spend", "All ad clicks."),
  S("link_clicks", "Link clicks", "number", "spend", "Clicks to your site."),
  S("reach", "Reach", "number", "spend", "People reached (summed over days)."),

  D("mer", "Blended ROAS (MER)", "multiplier", "efficiency", "Net sales divided by total ad spend."),
  D("performance_mer", "Performance MER", "multiplier", "efficiency", "Net sales divided by performance spend only."),
  D("meta_roas", "Meta ROAS", "multiplier", "efficiency", "Meta-reported purchase value divided by Meta spend."),
  D("google_roas", "Google ROAS", "multiplier", "efficiency", "Google-reported purchase value divided by Google spend."),
  S("meta_purchases", "Meta purchases", "number", "efficiency", "Purchases reported by Meta."),
  S("google_purchases", "Google purchases", "number", "efficiency", "Purchases reported by Google."),
  D("platform_roas", "Platform ROAS", "multiplier", "efficiency", "Platform-reported purchase value divided by spend, all channels."),
  D("cpa", "CPA", "inr", "efficiency", "Ad spend per order (blended).", false),
  D("cac", "CAC", "inr", "efficiency", "Ad spend per new-customer order.", false),
  D("ctr", "CTR", "percent", "efficiency", "Clicks divided by impressions."),
  D("cpc", "CPC", "inr", "efficiency", "Spend per click.", false),
  D("cpm", "CPM", "inr", "efficiency", "Spend per 1,000 impressions.", false),

  S("cod_orders", "COD orders", "number", "india", "Cash-on-delivery orders."),
  S("prepaid_orders", "Prepaid orders", "number", "india", "Prepaid orders."),
  D("cod_pct", "COD share", "percent", "india", "COD orders as a share of orders.", false),
  D("prepaid_pct", "Prepaid share", "percent", "india", "Prepaid orders as a share of orders."),
  S("rto_orders", "RTO / returned orders", "number", "india", "Orders returned to origin or returned by customers.", false),
  D("rto_pct", "RTO %", "percent", "india", "Returned orders as a share of orders.", false),
  S("rto_net_sales", "RTO sales", "inr", "india", "Net sales of orders delivered back to you (RTO).", false),
  D("net_of_rto_sales", "Net-of-RTO sales", "inr", "india", "Net sales minus RTO orders."),
  D("delivered_roas", "Delivered ROAS", "multiplier", "india", "Net-of-RTO sales divided by ad spend."),
];

export const METRIC_BY_KEY: Record<string, MetricDef> = Object.fromEntries(METRICS.map((x) => [x.key, x]));

export const DEFAULT_KPI_KEYS: string[] = ["net_sales", "orders", "ad_spend", "mer", "aov", "cod_pct"];

export function baseVariableKeys(): string[] {
  return METRICS.map((x) => x.key);
}

// Pure, client-safe filter helpers live in the server/analytics folder but have no server deps.
export { parseFilters, serializeFilters, resolveCompareRange, presetRange } from "@/server/analytics/filters";
