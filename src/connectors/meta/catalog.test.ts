import { test } from "node:test";
import assert from "node:assert/strict";
import { parseShopifyIdsFromRetailerId as p } from "./catalog";

test("parses product and variant", () => {
  assert.deepEqual(p("shopify_IN_7654321098_43210987654"), { productId: "7654321098", variantId: "43210987654" });
});
test("single id and none", () => {
  assert.deepEqual(p("12345678"), { productId: "12345678" });
  assert.deepEqual(p("SKU-ABC"), {});
});
