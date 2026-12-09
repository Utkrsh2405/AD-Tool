export type Cmp =
  | "=" | "!=" | ">" | ">=" | "<" | "<="
  | "contains" | "not_contains" | "in" | "not_in" | "has" | "not_has";

export type RuleField =
  | "in_stock_pct" | "total_inventory" | "price" | "compare_at_price" | "discount_pct"
  | "title" | "product_type" | "vendor" | "tag" | "collection"
  | "units_7d" | "units_30d" | "status" | "sku" | "has_image";

export interface Rule {
  field: RuleField;
  cmp: Cmp;
  value: string | number | boolean | (string | number)[];
}

export interface Group {
  op: "AND" | "OR";
  rules: (Rule | Group)[];
}

export type RuleTree = Group;

export interface ProductFacts {
  /** Max per-variant discount %, computed from variant rows (falls back to compareAtMax/maxPrice when absent). */
  discountPct?: number;
  id: string;
  title: string;
  productType: string | null;
  vendor: string | null;
  tags: string[];
  /** titles + handles, lowercased */
  collections: string[];
  status: string;
  minPrice: number;
  maxPrice: number;
  compareAtMax: number | null;
  inStockPct: number;
  totalInventory: number;
  units7d: number;
  units30d: number;
  skus: string[];
  hasImage: boolean;
}

export const MAX_DEPTH = 4;
export const MAX_RULES = 60;

export function isGroup(n: Rule | Group): n is Group {
  return (n as Group).op !== undefined && Array.isArray((n as Group).rules);
}
