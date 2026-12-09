import test from "node:test";
import assert from "node:assert/strict";
import { mapProducts, parseTokens, productDigitsFromRetailerId, retailerIdFor } from "./push-map";

const base = { id: "p1", shopifyId: "gid://shopify/Product/111", title: "Kurta", handle: "kurta", productType: "Ethnic", vendor: "Ranger", imageUrl: "https://x/y.jpg", minPrice: 999, compareAtMax: null, totalInventory: 5, shopDomain: "shop.example" };

test("retailer ids", () => {
  assert.equal(retailerIdFor("gid://shopify/Product/111", "gid://shopify/ProductVariant/222"), "shopify_111_222");
  assert.equal(productDigitsFromRetailerId("shopify_111_222"), "111");
});
test("sale price and warnings", () => {
  const [a] = mapProducts([{ ...base, variants: [{ shopifyId: "222", sku: "K1", price: 799, compareAtPrice: 999, inventoryQty: 0 }] }]);
  assert.equal(a.item.price, 999);
  assert.equal(a.item.salePrice, 799);
  assert.equal(a.item.availability, "out of stock");
  assert.ok(a.warnings.some((w) => /sold out/.test(w)));
});
test("missing image and price warn", () => {
  const [a] = mapProducts([{ ...base, imageUrl: null, variants: [{ shopifyId: "1", sku: null, price: 0, compareAtPrice: null, inventoryQty: 3 }] }]);
  assert.equal(a.warnings.length, 2);
});
test("tokens", () => {
  assert.deepEqual(parseTokens("a, b\nb  c"), ["a", "b", "c"]);
});
