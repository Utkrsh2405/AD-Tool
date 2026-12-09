import test from "node:test";
import assert from "node:assert/strict";
import { normalizeShopHandle, diffScopes, needsRenewal, friendlyTokenError } from "./shopify-helpers";

test("normalizeShopHandle", () => {
  assert.equal(normalizeShopHandle("terra-luna-india"), "terra-luna-india");
  assert.equal(normalizeShopHandle("  Terra-Luna-India.myshopify.com "), "terra-luna-india");
  assert.equal(normalizeShopHandle("https://terra-luna-india.myshopify.com/admin"), "terra-luna-india");
  assert.equal(normalizeShopHandle("https://admin.shopify.com/store/terra-luna-india/orders"), "terra-luna-india");
  assert.equal(normalizeShopHandle("terra luna"), "terra-luna");
  assert.equal(normalizeShopHandle("evil.com"), null);
  assert.equal(normalizeShopHandle(""), null);
  assert.equal(normalizeShopHandle("-bad"), null);
  assert.equal(normalizeShopHandle("a/../b.com"), "a");
});

test("diffScopes", () => {
  assert.deepEqual(diffScopes(["read_orders", "read_products"]), []);
  assert.deepEqual(diffScopes(["write_orders", "read_products"]), []);
  assert.deepEqual(diffScopes(["read_products"]), ["read_orders"]);
  assert.deepEqual(diffScopes([], ["read_all_orders"]), ["read_all_orders"]);
});

test("needsRenewal", () => {
  const now = Date.now();
  assert.equal(needsRenewal(null), false);
  assert.equal(needsRenewal(new Date(now + 3600_000), now), false);
  assert.equal(needsRenewal(new Date(now + 60_000), now), true);
});

test("friendlyTokenError hides raw text", () => {
  assert.match(friendlyTokenError(400, '{"error":"shop_not_permitted"}'), /organization/);
  assert.doesNotMatch(friendlyTokenError(500, "secret stack"), /secret stack/);
});
