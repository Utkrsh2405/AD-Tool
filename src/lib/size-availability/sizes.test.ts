import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateVariants, evaluateSizes, parseCoreSizes, sizeFromVariantTitle } from "./sizes";

test("size parsing", () => {
  assert.equal(sizeFromVariantTitle("Red / M"), "M");
  assert.equal(sizeFromVariantTitle("xl"), "XL");
  assert.equal(sizeFromVariantTitle("UK 9"), "9");
  assert.equal(sizeFromVariantTitle("Default Title"), null);
});
test("core sizes accept ranges and fall back to default", () => {
  assert.deepEqual(parseCoreSizes("7-9"), ["7", "8", "9"]);
  assert.deepEqual(parseCoreSizes(""), ["S", "M", "L", "XL"]);
});
test("flags advertised products with core sizes mostly out", () => {
  const sizes = aggregateVariants([
    { title: "S", inventoryQty: 0 }, { title: "M", inventoryQty: 0 }, { title: "L", inventoryQty: 4 }, { title: "XL", inventoryQty: 0 }, { title: "XXL", inventoryQty: 9 },
  ]);
  const core = ["S", "M", "L", "XL"];
  const v = evaluateSizes(sizes, core, true);
  assert.equal(v.flagged, true); assert.deepEqual(v.missingCore, ["S", "M", "XL"]);
  assert.equal(evaluateSizes(sizes, core, false).flagged, false);
});

import { sizeFromVariantTitle as _sv, parseCoreSizes as _pc } from "./sizes";
test("bare numeric variant titles match numeric core ranges", () => {
  const core = _pc("7-10");
  assert.equal(_sv("Red / 9"), "9");
  assert.ok(core.includes(_sv("8") as string));
});
