import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FIELD_META, describeTree, evaluateTree, validateTree,
  type Cmp, type Group, type ProductFacts, type Rule, type RuleField,
} from "./index";

const base: ProductFacts = {
  id: "p1", title: "Blue Cotton Kurta", productType: "Kurta", vendor: "Acme",
  tags: ["Bestseller", "Summer"], collections: ["new in", "new-in", "clearance"], status: "ACTIVE",
  minPrice: 1800, maxPrice: 2200, compareAtMax: 2750, inStockPct: 75, totalInventory: 40,
  units7d: 12, units30d: 50, skus: ["KUR-001-S", "KUR-001-M"], hasImage: true,
};
const f = (o: Partial<ProductFacts> = {}): ProductFacts => ({ ...base, ...o });
const r = (field: RuleField, cmp: Cmp, value: Rule["value"]): Rule => ({ field, cmp, value });
const and = (...rules: (Rule | Group)[]): Group => ({ op: "AND", rules });
const or = (...rules: (Rule | Group)[]): Group => ({ op: "OR", rules });
const ev = (rule: Rule, o?: Partial<ProductFacts>) => evaluateTree(and(rule), f(o));

test("number comparators on in_stock_pct", () => {
  assert.equal(ev(r("in_stock_pct", ">=", 75)), true);
  assert.equal(ev(r("in_stock_pct", ">", 75)), false);
  assert.equal(ev(r("in_stock_pct", "<", 80)), true);
  assert.equal(ev(r("in_stock_pct", "<=", 74)), false);
  assert.equal(ev(r("in_stock_pct", "=", 75)), true);
  assert.equal(ev(r("in_stock_pct", "!=", 75)), false);
});
test("price uses cheapest variant", () => {
  assert.equal(ev(r("price", ">", 1500)), true);
  assert.equal(ev(r("price", ">", 1800)), false);
  assert.equal(ev(r("price", "<=", 1800)), true);
});
test("numbers coerced from strings", () => {
  assert.equal(ev(r("price", ">", "1,500")), true);
  assert.equal(ev(r("total_inventory", "<", "abc")), false);
});
test("total_inventory, units", () => {
  assert.equal(ev(r("total_inventory", "<=", 40)), true);
  assert.equal(ev(r("units_7d", ">=", 12)), true);
  assert.equal(ev(r("units_30d", ">", 50)), false);
});
test("discount maths", () => {
  assert.equal(ev(r("discount_pct", ">=", 20)), true); // (2750-2200)/2750 = 20%
  assert.equal(ev(r("discount_pct", ">", 20)), false);
  assert.equal(ev(r("discount_pct", ">", 0), { compareAtMax: null }), false);
  assert.equal(ev(r("discount_pct", "=", 0), { compareAtMax: 2000 }), true); // compare-at below price
  assert.equal(ev(r("compare_at_price", ">", 2000)), true);
  assert.equal(ev(r("compare_at_price", "<", 1000), { compareAtMax: null }), false); // no compare-at never matches
});
test("text comparators are case-insensitive", () => {
  assert.equal(ev(r("title", "contains", "COTTON")), true);
  assert.equal(ev(r("title", "not_contains", "silk")), true);
  assert.equal(ev(r("title", "=", "blue cotton kurta")), true);
  assert.equal(ev(r("product_type", "=", "kurta")), true);
  assert.equal(ev(r("product_type", "!=", "Saree")), true);
  assert.equal(ev(r("vendor", "in", ["acme", "other"])), true);
  assert.equal(ev(r("vendor", "not_in", ["acme"])), false);
});
test("null text fields behave", () => {
  assert.equal(ev(r("vendor", "=", "acme"), { vendor: null }), false);
  assert.equal(ev(r("vendor", "!=", "acme"), { vendor: null }), true);
});
test("regex-like input is plain substring", () => {
  assert.equal(ev(r("title", "contains", ".*")), false);
  assert.equal(ev(r("title", "contains", "(")), false);
});
test("tag has / not_has / in / not_in", () => {
  assert.equal(ev(r("tag", "has", "bestseller")), true);
  assert.equal(ev(r("tag", "not_has", "Bestseller")), false);
  assert.equal(ev(r("tag", "in", ["x", "summer"])), true);
  assert.equal(ev(r("tag", "not_in", ["x", "summer"])), false);
});
test("collection matches title or handle", () => {
  assert.equal(ev(r("collection", "has", "New-In")), true);
  assert.equal(ev(r("collection", "not_has", "Clearance")), false);
  assert.equal(ev(r("collection", "not_has", "sale")), true);
});
test("sku and status and has_image", () => {
  assert.equal(ev(r("sku", "has", "kur-001-m")), true);
  assert.equal(ev(r("sku", "in", ["zzz"])), false);
  assert.equal(ev(r("status", "=", "active")), true);
  assert.equal(ev(r("status", "in", ["DRAFT", "ARCHIVED"])), false);
  assert.equal(ev(r("has_image", "=", true)), true);
  assert.equal(ev(r("has_image", "!=", true)), false);
  assert.equal(ev(r("has_image", "=", "yes"), { hasImage: false }), false);
});
test("AND / OR / nesting", () => {
  const t = and(r("price", ">", 1500), or(r("tag", "has", "Sale"), r("tag", "has", "Bestseller")), r("collection", "not_has", "Clearance"));
  assert.equal(evaluateTree(t, f()), false);
  assert.equal(evaluateTree(t, f({ collections: [] })), true);
  assert.equal(evaluateTree(or(r("price", "<", 1), r("units_7d", ">", 5)), f()), true);
});
test("evaluate is total on malformed input", () => {
  assert.equal(evaluateTree({ op: "AND", rules: [] }, f()), false);
  assert.equal(evaluateTree({ op: "AND", rules: [{ field: "nope", cmp: "=", value: 1 } as unknown as Rule] }, f()), false);
  assert.equal(ev(r("price", "contains", "1")), false);
  assert.equal(evaluateTree(null as unknown as Group, f()), false);
});
test("evaluate stops past depth limit", () => {
  let g: Group = and(r("price", ">", 1));
  for (let i = 0; i < 5; i++) g = and(g);
  assert.equal(evaluateTree(g, f()), false);
});

test("validate accepts and normalises", () => {
  const v = validateTree({ op: "AND", rules: [{ field: "price", cmp: ">", value: "1500" }, { field: "tag", cmp: "in", value: "a, b" }, { field: "has_image", cmp: "=", value: "true" }] });
  assert.equal(v.ok, true);
  if (v.ok) {
    assert.deepEqual(v.tree.rules[0], { field: "price", cmp: ">", value: 1500 });
    assert.deepEqual(v.tree.rules[1], { field: "tag", cmp: "in", value: ["a", "b"] });
    assert.deepEqual(v.tree.rules[2], { field: "has_image", cmp: "=", value: true });
  }
});
test("validate rejects empty group", () => {
  const v = validateTree({ op: "AND", rules: [] });
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.error, /empty/);
  assert.equal(validateTree({ op: "AND", rules: [{ op: "OR", rules: [] }] }).ok, false);
});
test("validate rejects bad field, cmp, value, op, non-object", () => {
  assert.equal(validateTree({ op: "AND", rules: [{ field: "x", cmp: "=", value: 1 }] }).ok, false);
  assert.equal(validateTree({ op: "AND", rules: [{ field: "price", cmp: "has", value: 1 }] }).ok, false);
  assert.equal(validateTree({ op: "AND", rules: [{ field: "price", cmp: ">", value: "abc" }] }).ok, false);
  assert.equal(validateTree({ op: "XOR", rules: [{ field: "price", cmp: ">", value: 1 }] }).ok, false);
  assert.equal(validateTree("hi").ok, false);
  assert.equal(validateTree(null).ok, false);
  assert.equal(validateTree({ op: "AND", rules: [{ field: "tag", cmp: "has", value: "  " }] }).ok, false);
  assert.equal(validateTree({ op: "AND", rules: [{ field: "tag", cmp: "in", value: [] }] }).ok, false);
});
test("validate enforces depth 4 and 60 rules", () => {
  let g: Group = and(r("price", ">", 1));
  for (let i = 0; i < 3; i++) g = and(g); // 4 levels
  assert.equal(validateTree(g).ok, true);
  assert.equal(validateTree(and(g)).ok, false); // 5 levels
  const many = and(...Array.from({ length: 61 }, () => r("price", ">", 1)));
  assert.equal(validateTree(many).ok, false);
  assert.equal(validateTree(and(...Array.from({ length: 60 }, () => r("price", ">", 1)))).ok, true);
});

test("describeTree: brief example sentence", () => {
  const t = and(r("in_stock_pct", ">=", 70), r("price", ">", 1500), r("tag", "has", "Bestseller"), r("collection", "not_has", "Clearance"));
  assert.equal(describeTree(t), 'Products that are in stock (70%+ of sizes), priced above ₹1,500, tagged "Bestseller" and not in "Clearance"');
});
test("describeTree: lakh formatting and OR groups", () => {
  assert.equal(describeTree(and(r("price", ">=", 150000))), "Products that are priced ₹1.5L or more");
  assert.equal(describeTree(and(r("price", "<", 99999))), "Products that are priced below ₹99,999");
  assert.equal(
    describeTree(and(r("units_7d", ">", 5), or(r("tag", "has", "A"), r("tag", "has", "B")))),
    'Products that are selling more than 5 units in 7 days and (tagged "A" or tagged "B")',
  );
});
test("describeTree: discount, inventory, text, image", () => {
  assert.equal(describeTree(and(r("discount_pct", ">=", 20))), "Products that are discounted by 20% or more");
  assert.equal(describeTree(and(r("total_inventory", "<=", 5))), "Products that are with 5 or fewer units in stock");
  assert.equal(describeTree(and(r("title", "contains", "kurta"))), 'Products that are with a title containing "kurta"');
  assert.equal(describeTree(and(r("has_image", "=", true))), "Products that are with an image");
  assert.equal(describeTree(and(r("tag", "in", ["a", "b", "c"]))), 'Products that are tagged "a", "b" or "c"');
});

import { hashIds } from "./hash";
test("hashIds stable regardless of order and duplicates", () => {
  assert.equal(hashIds(["b", "a", "c"]), hashIds(["c", "a", "b", "a"]));
  assert.notEqual(hashIds(["a", "b"]), hashIds(["a", "c"]));
  assert.match(hashIds([]), /^[0-9a-f]{64}$/);
});

test("FIELD_META covers every field with valid comparators", () => {
  assert.equal(FIELD_META.length, 15);
  for (const m of FIELD_META) {
    assert.ok(m.cmps.length > 0);
    if (m.kind === "number") assert.ok(m.cmps.includes(">="));
    if (m.kind === "list") assert.ok(m.cmps.includes("has"));
  }
  assert.ok(FIELD_META.find((m) => m.field === "price")?.hint?.includes("cheapest"));
});

const numCases: [RuleField, Cmp, number, boolean][] = [
  ["total_inventory", ">", 39, true], ["total_inventory", "<", 40, false],
  ["units_7d", "=", 12, true], ["units_30d", "!=", 50, false],
  ["compare_at_price", ">=", 2750, true], ["discount_pct", "<", 21, true],
];
for (const [field, cmp, value, want] of numCases) {
  test(`table: ${field} ${cmp} ${value}`, () => assert.equal(ev(r(field, cmp, value)), want));
}
test("table: in_stock_pct 0 product excluded by >= 70", () => assert.equal(ev(r("in_stock_pct", ">=", 70), { inStockPct: 0 }), false));
test("table: describe empty tree", () => assert.equal(describeTree({ op: "AND", rules: [] }), "All products"));
