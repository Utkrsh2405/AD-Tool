import { test } from "node:test";
import assert from "node:assert/strict";
import { buildItemsBatchRequests, buildRetailerId, itemProblem, mapDiagnostic, mapHandleStatus, toMetaItem } from "./catalog-push";
import { parseShopifyIdsFromRetailerId } from "../catalog";
import type { CatalogPushProduct } from "@/lib/studio/meta-contract";

const p = (n: number): CatalogPushProduct => ({ productId: "p" + n, retailerId: buildRetailerId("gid://shopify/Product/1234567" + n, "99887766" + n), title: "Tee", description: "", url: "https://x.in/p", imageUrl: "https://x.in/i.jpg", price: 999, availability: "in stock" });

test("retailer id round-trips through parseShopifyIdsFromRetailerId", () => {
  const id = buildRetailerId("gid://shopify/Product/7654321098", "43210987654");
  assert.equal(id, "shopify_IN_7654321098_43210987654");
  assert.deepEqual(parseShopifyIdsFromRetailerId(id), { productId: "7654321098", variantId: "43210987654" });
});
test("item mapping: INR price format, sale price, labels", () => {
  const i = toMetaItem({ ...p(1), salePrice: 799.5, customLabels: { custom_label_0: "bestseller" } });
  assert.equal(i.price, "999.00 INR");
  assert.equal(i.sale_price, "799.50 INR");
  assert.equal(i.custom_label_0, "bestseller");
  assert.equal(i.image_link, "https://x.in/i.jpg");
});
test("validation", () => {
  assert.equal(itemProblem(p(1)), null);
  assert.match(itemProblem({ ...p(1), price: 0 })!, /price/);
  assert.match(itemProblem({ ...p(1), salePrice: 2000 })!, /sale price/);
  assert.match(itemProblem({ ...p(1), imageUrl: "" })!, /image/);
});
test("batches stay under 3000", () => {
  const items = Array.from({ length: 6001 }, (_, n) => p(n));
  const b = buildItemsBatchRequests(items, "CREATE");
  assert.ok(b.every((x) => x.length < 3000));
  assert.equal(b.flat().length, 6001);
  assert.deepEqual(buildItemsBatchRequests([p(1)], "DELETE")[0][0].data, { id: p(1).retailerId });
});
test("status + diagnostics mapping", () => {
  const s = mapHandleStatus("h", { status: "finished", errors_total_count: 1, errors: [{ id: "r1", message: "bad image" }] });
  assert.equal(s.status, "FINISHED");
  assert.equal(s.errorSamples?.[0].retailerId, "r1");
  assert.equal(mapHandleStatus("h", { status: "in_progress" }).status, "IN_PROGRESS");
  assert.equal(mapDiagnostic({ severity: "MUST_FIX", type: "MISSING_IMAGE", number_of_affected_items: 4 }).severity, "ERROR");
});
