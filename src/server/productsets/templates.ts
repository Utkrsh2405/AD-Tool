import type { RuleTree } from "@/lib/productsets";

export interface SetTemplate {
  key: string;
  name: string;
  description: string;
  tree: RuleTree;
  suggestedGoogleLabel?: string;
}

export const SET_TEMPLATES: SetTemplate[] = [
  {
    key: "bestsellers-in-stock",
    name: "Bestsellers in stock",
    description: "Your top sellers that still have most sizes available.",
    suggestedGoogleLabel: "bestsellers_in_stock",
    tree: { op: "AND", rules: [
      { field: "in_stock_pct", cmp: ">=", value: 70 },
      { field: "tag", cmp: "has", value: "Bestseller" },
    ] },
  },
  {
    key: "new-arrivals",
    name: "New arrivals",
    description: "Products in your New Arrivals collection or tagged New, in stock.",
    suggestedGoogleLabel: "new_arrivals",
    tree: { op: "AND", rules: [
      { op: "OR", rules: [
        { field: "collection", cmp: "has", value: "new-arrivals" },
        { field: "tag", cmp: "has", value: "New" },
      ] },
      { field: "in_stock_pct", cmp: ">=", value: 50 },
    ] },
  },
  {
    key: "discounted",
    name: "Discounted items",
    description: "Products on sale with at least 20% off the compare-at price.",
    suggestedGoogleLabel: "on_sale",
    tree: { op: "AND", rules: [
      { field: "discount_pct", cmp: ">=", value: 20 },
      { field: "in_stock_pct", cmp: ">", value: 0 },
    ] },
  },
  {
    key: "premium-in-stock",
    name: "Premium in stock",
    description: "Higher-priced products (Rs 1,500+) with healthy stock.",
    suggestedGoogleLabel: "premium_in_stock",
    tree: { op: "AND", rules: [
      { field: "price", cmp: ">=", value: 1500 },
      { field: "in_stock_pct", cmp: ">=", value: 70 },
    ] },
  },
  {
    key: "low-stock-stop-ads",
    name: "Low stock: stop ads",
    description: "Nearly sold-out products. Use it to exclude them from ads so you do not pay for clicks you cannot fulfil.",
    suggestedGoogleLabel: "pause_low_stock",
    tree: { op: "OR", rules: [
      { field: "total_inventory", cmp: "<=", value: 5 },
      { field: "in_stock_pct", cmp: "<", value: 30 },
    ] },
  },
  {
    key: "high-sellers-7d",
    name: "High sellers this week",
    description: "Products selling fastest over the last 7 days and still in stock.",
    suggestedGoogleLabel: "high_sellers_7d",
    tree: { op: "AND", rules: [
      { field: "units_7d", cmp: ">=", value: 10 },
      { field: "in_stock_pct", cmp: ">=", value: 50 },
    ] },
  },
  {
    key: "everything-in-stock",
    name: "Everything in stock",
    description: "Every product that has at least one size available.",
    suggestedGoogleLabel: "in_stock",
    tree: { op: "AND", rules: [{ field: "in_stock_pct", cmp: ">", value: 0 }] },
  },
];
