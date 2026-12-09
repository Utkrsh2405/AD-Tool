import test from "node:test";
import assert from "node:assert/strict";
import { overrideMetaItem, overrideMerchantProduct, excludedProductIds, resolvePrices, imageLimitationNote } from "./push-integration";
import { toMetaItem } from "@/connectors/meta/studio/catalog-push";
import { buildProductInput } from "@/connectors/google/merchant-push";
import type { CatalogPushProduct } from "@/lib/studio/meta-contract";
import type { MerchantPushProduct } from "@/lib/studio/google-contract";

const meta: CatalogPushProduct = { productId: "p", retailerId: "shopify_1_2", title: "Kurta", description: "d", url: "https://s.in/p", imageUrl: "https://i.in/a.jpg", price: 1299, salePrice: 999, availability: "in stock", condition: "new", brand: "R" };
const goog: MerchantPushProduct = { productId: "p", offerId: "o", title: "Kurta", description: "d", link: "https://s.in/p", imageLink: "https://i.in/a.jpg", priceInr: 1299, salePriceInr: 999, availability: "in_stock", condition: "new", brand: "R" };

test("no overrides: same object back (no regression)", () => {
  assert.equal(overrideMetaItem(meta, undefined).item, meta);
  assert.equal(overrideMetaItem(meta, []).item, meta);
  assert.equal(overrideMerchantProduct(goog, undefined).item, goog);
});
test("meta: title, description, image, labels, attributes reach the wire", () => {
  const r = overrideMetaItem(meta, [
    { field: "TITLE", value: "Festive Kurta" }, { field: "DESCRIPTION", value: "Soft cotton" }, { field: "IMAGE_URL", value: "https://i.in/b.jpg" },
    { field: "CUSTOM_LABEL_1", value: "diwali" }, { field: "GENDER", value: "female" }, { field: "AGE_GROUP", value: "adult" }, { field: "BRAND", value: "Ranger Co" },
    { field: "AVAILABILITY", value: "preorder" }, { field: "GOOGLE_CATEGORY", value: "Apparel > Kurtas" },
  ]);
  const w = toMetaItem(r.item);
  assert.equal(w.title, "Festive Kurta"); assert.equal(w.description, "Soft cotton"); assert.equal(w.image_link, "https://i.in/b.jpg");
  assert.equal(w.custom_label_1, "diwali"); assert.equal(w.gender, "female"); assert.equal(w.age_group, "adult"); assert.equal(w.brand, "Ranger Co");
  assert.equal(w.availability, "preorder"); assert.equal(w.google_product_category, "Apparel > Kurtas");
  assert.equal(w.price, "1299.00 INR"); assert.equal(w.sale_price, "999.00 INR");
  assert.equal(r.excluded, false);
});
test("price override is the selling price in INR", () => {
  assert.deepEqual(resolvePrices(1299, 999, 799), { price: 1299, sale: 799 });
  assert.deepEqual(resolvePrices(1299, 999, 1500), { price: 1500 });
  assert.deepEqual(resolvePrices(1299, undefined, 1100), { price: 1100 });
  const m = toMetaItem(overrideMetaItem(meta, [{ field: "PRICE_OVERRIDE", value: 799.5 }]).item);
  assert.equal(m.price, "1299.00 INR"); assert.equal(m.sale_price, "799.50 INR");
  const g = buildProductInput(overrideMerchantProduct(goog, [{ field: "PRICE_OVERRIDE", value: 1500 }]).item) as { productAttributes: Record<string, unknown> };
  assert.deepEqual(g.productAttributes.price, { amountMicros: "1500000000", currencyCode: "INR" });
  assert.equal(g.productAttributes.salePrice, undefined);
});
test("google: attributes, labels, availability", () => {
  const r = overrideMerchantProduct(goog, [{ field: "CUSTOM_LABEL_0", value: "hero" }, { field: "GENDER", value: "unisex" }, { field: "AGE_GROUP", value: "kids" }, { field: "AVAILABILITY", value: "out of stock" }, { field: "GOOGLE_CATEGORY", value: "1604" }, { field: "TITLE", value: "T" }]);
  const a = (buildProductInput(r.item) as { productAttributes: Record<string, unknown> }).productAttributes;
  assert.equal(a.customLabel0, "hero"); assert.equal(a.gender, "UNISEX"); assert.equal(a.ageGroup, "KIDS"); assert.equal(a.availability, "OUT_OF_STOCK"); assert.equal(a.googleProductCategory, "1604"); assert.equal(a.title, "T");
});
test("exclusion is per platform; invalid values ignored", () => {
  assert.equal(overrideMetaItem(meta, [{ field: "EXCLUDE", value: { platforms: ["GOOGLE"] } }]).excluded, false);
  assert.equal(overrideMerchantProduct(goog, [{ field: "EXCLUDE", value: { platforms: ["GOOGLE"] } }]).excluded, true);
  assert.equal(overrideMetaItem(meta, [{ field: "EXCLUDE", value: { platforms: [] } }]).excluded, true);
  assert.equal(overrideMetaItem(meta, [{ field: "PRICE_OVERRIDE", value: -5 }, { field: "NOPE", value: 1 }]).item.price, 1299);
  const by = new Map([["a", [{ field: "EXCLUDE", value: { platforms: ["META"] } }]], ["b", [{ field: "TITLE", value: "x" }]]]);
  assert.deepEqual([...excludedProductIds(by, "META")], ["a"]);
  assert.deepEqual([...excludedProductIds(by, "GOOGLE")], []);
});
test("image crop limitation is stated honestly", () => {
  assert.equal(imageLimitationNote({ width: 600, height: 600, mode: "fill" }), null);
  assert.match(imageLimitationNote({ width: 800, height: 1000, mode: "zoom" })!, /original pictures/);
});
