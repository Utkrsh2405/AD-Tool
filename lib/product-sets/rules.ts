import { z } from "zod";

export const productFields = {
  title: { label: "Title", kind: "text" },
  vendor: { label: "Vendor", kind: "text" },
  productType: { label: "Product type", kind: "text" },
  status: { label: "Status", kind: "text" },
  sku: { label: "Any variant SKU", kind: "text" },
  tag: { label: "Tags", kind: "list" },
  collection: { label: "Collections", kind: "list" },
  price: { label: "Lowest variant price", kind: "number" },
  inventory: { label: "Total inventory", kind: "number" },
  salesVelocity: { label: "Sales velocity", kind: "number" },
} as const;
export type ProductField = keyof typeof productFields;

export const textOperators = {
  equals: "equals",
  not_equals: "does not equal",
  contains: "contains",
  not_contains: "does not contain",
  starts_with: "starts with",
} as const;
export const listOperators = { includes: "includes", excludes: "excludes" } as const;
export const numberOperators = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=" } as const;
export const productOperators = { ...textOperators, ...listOperators, ...numberOperators };
export type ProductOperator = keyof typeof productOperators;

const fieldKeys = Object.keys(productFields) as [ProductField, ...ProductField[]];
const operatorKeys = Object.keys(productOperators) as [ProductOperator, ...ProductOperator[]];

export function operatorsFor(field: ProductField): Record<string, string> {
  const kind = productFields[field].kind;
  return kind === "number" ? numberOperators : kind === "list" ? listOperators : textOperators;
}

const conditionSchema = z.object({
  field: z.enum(fieldKeys),
  operator: z.enum(operatorKeys),
  value: z.string().trim().min(1).max(200),
}).superRefine((condition, ctx) => {
  if (!(condition.operator in operatorsFor(condition.field))) {
    ctx.addIssue({ code: "custom", message: `Operator is not valid for ${productFields[condition.field].label}.` });
  }
  if (productFields[condition.field].kind === "number" && !Number.isFinite(Number(condition.value))) {
    ctx.addIssue({ code: "custom", message: `${productFields[condition.field].label} needs a number.` });
  }
});
export type ProductCondition = z.infer<typeof conditionSchema>;

const groupSchema = z.object({
  combinator: z.enum(["AND", "OR"]),
  conditions: z.array(conditionSchema).min(1).max(10),
});

export const productRuleTreeSchema = z.object({
  combinator: z.enum(["AND", "OR"]),
  groups: z.array(groupSchema).min(1).max(5),
});
export type ProductRuleTree = z.infer<typeof productRuleTreeSchema>;

/** Size of the rule builder form. */
export const PRODUCT_SET_GROUPS = 2;
export const PRODUCT_SET_CONDITIONS = 3;

export type ProductSnapshot = {
  title: string;
  vendor: string | null;
  productType: string | null;
  status: string | null;
  tags: string[];
  collections: string[];
  skus: string[];
  prices: number[];
  inventory: number;
  salesVelocity: number | null;
};

const normalize = (value: string) => value.trim().toLowerCase();

function textMatches(operator: ProductOperator, actual: string | null, expected: string) {
  const value = normalize(actual ?? "");
  const target = normalize(expected);
  switch (operator) {
    case "equals": return value === target;
    case "not_equals": return value !== target;
    case "contains": return value.includes(target);
    case "not_contains": return !value.includes(target);
    case "starts_with": return value.startsWith(target);
    default: return false;
  }
}

function numberMatches(operator: ProductOperator, actual: number | null, expected: number) {
  if (actual === null) return false;
  switch (operator) {
    case "gt": return actual > expected;
    case "gte": return actual >= expected;
    case "lt": return actual < expected;
    case "lte": return actual <= expected;
    case "eq": return actual === expected;
    default: return false;
  }
}

export function conditionMatches(condition: ProductCondition, product: ProductSnapshot) {
  switch (condition.field) {
    case "title": return textMatches(condition.operator, product.title, condition.value);
    case "vendor": return textMatches(condition.operator, product.vendor, condition.value);
    case "productType": return textMatches(condition.operator, product.productType, condition.value);
    case "status": return textMatches(condition.operator, product.status, condition.value);
    case "sku": {
      const negated = condition.operator === "not_equals" || condition.operator === "not_contains";
      const matches = product.skus.map((sku) => textMatches(condition.operator, sku, condition.value));
      return negated ? matches.every(Boolean) : matches.some(Boolean);
    }
    case "tag":
    case "collection": {
      const values = (condition.field === "tag" ? product.tags : product.collections).map(normalize);
      const present = values.includes(normalize(condition.value));
      return condition.operator === "includes" ? present : !present;
    }
    case "price":
      return numberMatches(condition.operator, product.prices.length ? Math.min(...product.prices) : null, Number(condition.value));
    case "inventory":
      return numberMatches(condition.operator, product.inventory, Number(condition.value));
    case "salesVelocity":
      return numberMatches(condition.operator, product.salesVelocity, Number(condition.value));
  }
}

function combine(combinator: "AND" | "OR", results: boolean[]) {
  return combinator === "AND" ? results.every(Boolean) : results.some(Boolean);
}

export function productMatches(tree: ProductRuleTree, product: ProductSnapshot) {
  return combine(
    tree.combinator,
    tree.groups.map((group) =>
      combine(group.combinator, group.conditions.map((condition) => conditionMatches(condition, product))),
    ),
  );
}

export function describeTree(tree: ProductRuleTree) {
  return tree.groups
    .map((group) => {
      const text = group.conditions
        .map((condition) => `${productFields[condition.field].label} ${productOperators[condition.operator]} "${condition.value}"`)
        .join(` ${group.combinator} `);
      return tree.groups.length > 1 ? `(${text})` : text;
    })
    .join(` ${tree.combinator} `);
}

export const DEFAULT_META_ITEM_ID_TEMPLATE = "{variantId}";
export const DEFAULT_GOOGLE_ITEM_ID_TEMPLATE = "shopify_{country}_{productId}_{variantId}";

export function renderItemId(
  template: string,
  values: { productId: string; variantId: string; sku: string | null; country: string },
) {
  return template
    .replaceAll("{productId}", values.productId)
    .replaceAll("{variantId}", values.variantId)
    .replaceAll("{sku}", values.sku ?? "")
    .replaceAll("{country}", values.country);
}
