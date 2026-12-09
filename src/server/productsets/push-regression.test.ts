/**
 * Regression suite: pins the push payloads that existed BEFORE catalog overrides were integrated.
 * With no overrides, every payload below must stay byte-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mapProducts, retailerIdFor, type MapProduct } from "@/server/meta-studio/push-map";
import { buildItemsBatchRequests, toMetaItem, itemProblem } from "@/connectors/meta/studio/catalog-push";
import { buildProductInput, toMerchantPushProduct, pushProblem } from "@/connectors/google/merchant-push";
import { computeLabelAssignments } from "./push-google";

const prod: MapProduct = {
  id: "p1", shopifyId: "gid://shopify/Product/111", title: "Cotton Kurta", handle: "cotton-kurta", productType: "Kurta", vendor: "Ranger",
  imageUrl: "https://cdn.x.in/k.jpg", minPrice: 999, compareAtMax: 1299, totalInventory: 5, shopDomain: "shop.ranger.in",
  variants: [
    { shopifyId: "gid://shopify/ProductVariant/1", sku: "K1", price: 999, compareAtPrice: 1299, inventoryQty: 3 },
    { shopifyId: "gid://shopify/ProductVariant/2", sku: "K2", price: 1299, compareAtPrice: null, inventoryQty: 0 },
  ],
};

test("meta: mapProducts golden payloads", () => {
  const m = mapProducts([prod]);
  assert.equal(m.length, 2);
  assert.deepEqual(m[0].item, {
    productId: "p1", retailerId: "shopify_111_1", title: "Cotton Kurta", description: "Cotton Kurta - Kurta - Ranger",
    url: "https://shop.ranger.in/products/cotton-kurta", imageUrl: "https://cdn.x.in/k.jpg", price: 1299, salePrice: 999,
    availability: "in stock", condition: "new", brand: "Ranger", category: "Kurta",
  });
  assert.deepEqual(m[0].warnings, []);
  assert.equal(m[1].item.availability, "out of stock");
  assert.equal(m[1].item.salePrice, undefined);
  assert.deepEqual(m[1].warnings, ["Out of stock. It will show as sold out."]);
  assert.equal(retailerIdFor("gid://shopify/Product/9"), "shopify_9");
});

test("meta: toMetaItem golden wire format", () => {
  const item = mapProducts([prod])[0].item;
  assert.deepEqual(toMetaItem({ ...item, customLabels: { custom_label_2: "hot" } }), {
    id: "shopify_111_1", title: "Cotton Kurta", description: "Cotton Kurta - Kurta - Ranger", availability: "in stock", condition: "new",
    price: "1299.00 INR", link: "https://shop.ranger.in/products/cotton-kurta", image_link: "https://cdn.x.in/k.jpg",
    sale_price: "999.00 INR", brand: "Ranger", product_type: "Kurta", custom_label_2: "hot",
  });
  assert.equal(itemProblem(item), null);
  assert.deepEqual(buildItemsBatchRequests([item], "DELETE")[0], [{ method: "DELETE", data: { id: "shopify_111_1" } }]);
  assert.equal(buildItemsBatchRequests([item], "UPDATE")[0][0].method, "UPDATE");
});

test("google: toMerchantPushProduct + buildProductInput golden", () => {
  const p = toMerchantPushProduct(
    { id: "p1", shopifyId: "111", title: "Cotton Kurta", handle: "cotton-kurta", vendor: "Ranger", productType: "Kurta", imageUrl: "https://cdn.x.in/k.jpg" },
    { shopifyId: "1", title: "M", price: "999", compareAtPrice: "1299", inventoryQty: 2, sku: "K1", barcode: null },
    { storeDomain: "shop.ranger.in" });
  assert.equal(pushProblem(p), null);
  assert.deepEqual(buildProductInput(p), {
    offerId: "shopify_IN_111_1", contentLanguage: "en", feedLabel: "IN",
    productAttributes: {
      title: "Cotton Kurta - M", description: "Cotton Kurta - M (Kurta)", link: "https://shop.ranger.in/products/cotton-kurta",
      imageLink: "https://cdn.x.in/k.jpg", availability: "IN_STOCK", condition: "NEW",
      price: { amountMicros: "1299000000", currencyCode: "INR" }, salePrice: { amountMicros: "999000000", currencyCode: "INR" },
      brand: "Ranger", mpn: "K1",
    },
  });
});

test("google: supplemental custom-label assignment (priority, slots)", () => {
  const a = computeLabelAssignments([
    { id: "b", priority: 2, slot: "custom_label_0", value: "B", productIds: new Set(["p1", "p2"]) },
    { id: "a", priority: 1, slot: "custom_label_0", value: "A", productIds: new Set(["p1"]) },
    { id: "c", priority: 3, slot: "custom_label_1", value: "C", productIds: new Set(["p1"]) },
  ]);
  assert.deepEqual(a.get("p1"), { custom_label_0: "A", custom_label_1: "C" });
  assert.deepEqual(a.get("p2"), { custom_label_0: "B" });
});
