import test from "node:test";
import assert from "node:assert/strict";
import { buildOfferId, buildProductInput, mapProductStatus, pushProblem, toMerchantPushProduct } from "./merchant-push";
import { parseOfferId } from "./merchant";

test("offerId round-trips through parseOfferId", () => {
  assert.deepEqual(parseOfferId(buildOfferId("123", "456")), { productId: "123", variantId: "456" });
});
test("productInput shape", () => {
  const p = toMerchantPushProduct(
    { id: "p", shopifyId: "123", title: "Shoe", handle: "shoe", vendor: "Acme", imageUrl: "https://i.in/a.jpg" },
    { shopifyId: "456", title: "M / Red", price: "999.00", compareAtPrice: "1299", inventoryQty: 3, sku: "S1", barcode: "8901234567890" },
    { storeDomain: "https://shop.in/", labels: { custom_label_1: "best" } });
  assert.equal(pushProblem(p), null);
  const i = buildProductInput(p) as { productAttributes: Record<string, unknown>; feedLabel: string };
  assert.equal(i.feedLabel, "IN");
  assert.deepEqual(i.productAttributes.price, { amountMicros: "1299000000", currencyCode: "INR" });
  assert.deepEqual(i.productAttributes.salePrice, { amountMicros: "999000000", currencyCode: "INR" });
  assert.equal(i.productAttributes.availability, "IN_STOCK");
  assert.equal(i.productAttributes.customLabel1, "best");
  assert.deepEqual(i.productAttributes.gtins, ["8901234567890"]);
  assert.equal(p.link, "https://shop.in/products/shoe");
});
test("problems and status mapping", () => {
  assert.ok(pushProblem({ productId: "p", offerId: "o", title: "t", description: "", link: "https://a.in", imageLink: "", priceInr: 1, availability: "in_stock" }));
  assert.equal(mapProductStatus({ productStatus: { destinationStatuses: [{ approvedCountries: ["IN"] }] } }), "APPROVED");
  assert.equal(mapProductStatus({ productStatus: { destinationStatuses: [{ disapprovedCountries: ["IN"] }] } }), "DISAPPROVED");
  assert.equal(mapProductStatus({}), "UNKNOWN");
});
