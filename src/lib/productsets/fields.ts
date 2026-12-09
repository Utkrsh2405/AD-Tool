import type { Cmp, RuleField } from "./types";

export interface FieldMeta {
  field: RuleField;
  label: string;
  kind: "number" | "text" | "list" | "bool";
  cmps: Cmp[];
  hint?: string;
}

const NUM: Cmp[] = [">", ">=", "<", "<=", "=", "!="];
const TEXT: Cmp[] = ["=", "!=", "contains", "not_contains", "in", "not_in"];
const LIST: Cmp[] = ["has", "not_has", "in", "not_in"];

export const FIELD_META: FieldMeta[] = [
  { field: "in_stock_pct", label: "In-stock variants %", kind: "number", cmps: NUM, hint: "Share of sizes/variants that are in stock (0-100)." },
  { field: "total_inventory", label: "Total inventory", kind: "number", cmps: NUM, hint: "Units in stock across all variants." },
  { field: "price", label: "Price", kind: "number", cmps: NUM, hint: "Compared against the cheapest variant's price, in rupees." },
  { field: "compare_at_price", label: "Compare-at price", kind: "number", cmps: NUM, hint: "Highest 'was' price across variants. Products without one count as 0." },
  { field: "discount_pct", label: "Discount %", kind: "number", cmps: NUM, hint: "How far the best price is below the compare-at price. 0 when not discounted." },
  { field: "title", label: "Title", kind: "text", cmps: TEXT, hint: "Not case sensitive. 'contains' matches part of the title." },
  { field: "product_type", label: "Product type", kind: "text", cmps: TEXT },
  { field: "vendor", label: "Vendor", kind: "text", cmps: TEXT },
  { field: "tag", label: "Tag", kind: "list", cmps: LIST, hint: "'is any of' matches if the product has at least one of the tags." },
  { field: "collection", label: "Collection", kind: "list", cmps: LIST, hint: "Match by collection name or handle." },
  { field: "units_7d", label: "Units sold (7 days)", kind: "number", cmps: NUM },
  { field: "units_30d", label: "Units sold (30 days)", kind: "number", cmps: NUM },
  { field: "status", label: "Shopify status", kind: "text", cmps: ["=", "!=", "in", "not_in"], hint: "ACTIVE, DRAFT or ARCHIVED. Sets only include ACTIVE products unless you use this rule." },
  { field: "sku", label: "SKU", kind: "list", cmps: LIST, hint: "Matches any variant SKU." },
  { field: "has_image", label: "Has an image", kind: "bool", cmps: ["=", "!="] },
];

export function fieldMeta(f: string): FieldMeta | undefined {
  return FIELD_META.find((m) => m.field === f);
}
