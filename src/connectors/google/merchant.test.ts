import test from "node:test";
import assert from "node:assert/strict";
import { parseOfferId, productInputId } from "./merchant";

test("parseOfferId", () => {
  assert.deepEqual(parseOfferId("shopify_IN_123_456"), { productId: "123", variantId: "456" });
  assert.deepEqual(parseOfferId("789"), { productId: "789" });
  assert.deepEqual(parseOfferId("abc"), { productId: undefined });
});
test("productInputId", () => {
  assert.equal(Buffer.from(productInputId("en", "IN", "x"), "base64url").toString(), "en~IN~x");
});

import { computeLabelAssignments } from "../../server/productsets/push-google";
const S = (id: string, priority: number, slot: string, value: string, p: string[]) => ({ id, priority, slot, value, productIds: new Set(p) });
test("computeLabelAssignments priority winner", () => {
  const m = computeLabelAssignments([S("b", 5, "custom_label_0", "B", ["1", "2"]), S("a", 1, "custom_label_0", "A", ["1"])]);
  assert.deepEqual(m.get("1"), { custom_label_0: "A" });
  assert.deepEqual(m.get("2"), { custom_label_0: "B" });
});
test("computeLabelAssignments multi-slot and empty", () => {
  const m = computeLabelAssignments([S("a", 1, "custom_label_0", "A", ["1"]), S("b", 2, "custom_label_1", "B", ["1"])]);
  assert.deepEqual(m.get("1"), { custom_label_0: "A", custom_label_1: "B" });
  assert.equal(computeLabelAssignments([]).size, 0);
});
