import assert from "node:assert/strict";
import { test } from "node:test";
import { productMatches, productRuleTreeSchema, renderItemId, type ProductSnapshot } from "@/lib/product-sets/rules";

const product: ProductSnapshot = {
  title: "Linen Summer Shirt", vendor: "Acme", productType: "Shirts", status: "active",
  tags: ["Summer", "bestseller"], collections: ["Summer 2026", "summer-2026"], skus: ["LS-01", "LS-02"],
  prices: [49, 39], inventory: 12, salesVelocity: 2.5,
};

test("AND groups combine with OR across groups", () => {
  const tree = productRuleTreeSchema.parse({
    combinator: "OR",
    groups: [
      { combinator: "AND", conditions: [{ field: "vendor", operator: "equals", value: "Other" }] },
      { combinator: "AND", conditions: [{ field: "tag", operator: "includes", value: "summer" }, { field: "price", operator: "lt", value: "40" }] },
    ],
  });
  assert.equal(productMatches(tree, product), true);
});

test("negated and numeric conditions", () => {
  const tree = (field: string, operator: string, value: string) =>
    productRuleTreeSchema.parse({ combinator: "AND", groups: [{ combinator: "AND", conditions: [{ field, operator, value }] }] });
  assert.equal(productMatches(tree("sku", "not_contains", "LS-02"), product), false);
  assert.equal(productMatches(tree("collection", "excludes", "summer-2026"), product), false);
  assert.equal(productMatches(tree("inventory", "gte", "12"), product), true);
  assert.equal(productMatches(tree("salesVelocity", "gt", "1"), { ...product, salesVelocity: null }), false);
});

test("operators must fit the field type", () => {
  const parse = (field: string, operator: string, value: string) =>
    productRuleTreeSchema.safeParse({ combinator: "AND", groups: [{ combinator: "AND", conditions: [{ field, operator, value }] }] }).success;
  assert.equal(parse("price", "contains", "4"), false);
  assert.equal(parse("price", "gt", "abc"), false);
  assert.equal(parse("tag", "equals", "x"), false);
});

test("renderItemId fills catalog ID templates", () => {
  assert.equal(renderItemId("shopify_{country}_{productId}_{variantId}", { productId: "1", variantId: "2", sku: null, country: "GB" }), "shopify_GB_1_2");
});
