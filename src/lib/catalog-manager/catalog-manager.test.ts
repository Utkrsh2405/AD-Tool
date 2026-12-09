import test from "node:test";
import assert from "node:assert/strict";
import { deriveStatus, reasonTexts, type StatusInput } from "./products/status";
import { applyOverrides, applyTransform, isExcludedOn, type PushProduct } from "./overrides/apply";
import { parseOverrideValue } from "./overrides/fields";
import { parseImageConfig, placeImage } from "./overrides/image-config";

const base: StatusInput = { inStoploss: false, stoplossPlatforms: [], excludeOverride: null, catalogPlatforms: ["META", "GOOGLE"], items: [] };
test("status precedence", () => {
  assert.equal(deriveStatus(base), "ACTIVE");
  assert.equal(deriveStatus({ ...base, items: [{ platform: "META", platformStatus: "REJECTED" }] }), "DISAPPROVED");
  assert.equal(deriveStatus({ ...base, inStoploss: true }), "EXCLUDED");
  assert.equal(deriveStatus({ ...base, inStoploss: true, stoplossPlatforms: ["META"] }), "PARTIAL");
  assert.equal(deriveStatus({ ...base, excludeOverride: ["GOOGLE"], items: [{ platform: "META", platformStatus: "REJECTED" }] }), "PARTIAL");
  assert.equal(deriveStatus({ ...base, excludeOverride: [] }), "EXCLUDED");
  assert.equal(deriveStatus({ ...base, excludeOverride: ["META"], stoplossPlatforms: ["GOOGLE"], inStoploss: true }), "EXCLUDED");
  assert.equal(deriveStatus({ ...base, catalogPlatforms: ["META"], excludeOverride: ["META"] }), "EXCLUDED");
});
test("reason texts", () => {
  assert.deepEqual(reasonTexts([{ message: "Bad image" }, "Bad image", { code: "x" }]), ["Bad image", "x"]);
  assert.deepEqual(reasonTexts(null), []);
});
const p: PushProduct = { title: "Kurta", price: 999, availability: "in stock", customLabels: [null, null, null, null, null] };
test("applyOverrides", () => {
  const r = applyOverrides(p, [{ field: "TITLE", value: "New" }, { field: "PRICE_OVERRIDE", value: 799 }, { field: "CUSTOM_LABEL_2", value: "sale" }, { field: "BOGUS", value: 1 }, { field: "PRICE_OVERRIDE", value: "x" }]);
  assert.equal(r.product.title, "New");
  assert.equal(r.product.price, 799);
  assert.equal(r.product.customLabels[2], "sale");
  assert.equal(p.title, "Kurta");
  assert.deepEqual(r.applied, ["TITLE", "PRICE_OVERRIDE", "CUSTOM_LABEL_2"]);
});
test("exclude scope", () => {
  const a = applyOverrides(p, [{ field: "EXCLUDE", value: { platforms: ["META"] } }]);
  assert.equal(isExcludedOn(a, "META"), true);
  assert.equal(isExcludedOn(a, "GOOGLE"), false);
  assert.equal(isExcludedOn(applyOverrides(p, [{ field: "EXCLUDE", value: { platforms: [] } }]), "GOOGLE"), true);
  assert.equal(isExcludedOn(applyOverrides(p, []), "META"), false);
});
test("transforms", () => {
  assert.equal(applyTransform("Kurta", { kind: "prefix", value: "New " }), "New Kurta");
  assert.equal(applyTransform("Kurta", { kind: "suffix", value: " | Ranger" }), "Kurta | Ranger");
  assert.equal(applyTransform("a.b a.b", { kind: "find_replace", find: ".", replace: "-" }), "a-b a-b");
  assert.equal(applyTransform("Red red", { kind: "find_replace", find: "RED", replace: "Blue", ignoreCase: true }), "Blue Blue");
  assert.equal(applyTransform("x", { kind: "find_replace", find: "z", replace: "y" }), null);
  assert.equal(applyTransform(1000, { kind: "percent", value: -10 }), 900);
});
test("value validation", () => {
  assert.equal(parseOverrideValue("PRICE_OVERRIDE", -1).ok, false);
  assert.equal(parseOverrideValue("IMAGE_URL", "http://x.com/a.jpg").ok, false);
  assert.equal(parseOverrideValue("GENDER", "unisex").ok, true);
  assert.equal(parseOverrideValue("TITLE", "  ").ok, false);
});
test("image config", () => {
  assert.deepEqual(parseImageConfig(undefined), { width: 600, height: 600, mode: "fill" });
  assert.equal(parseImageConfig({ width: 5 }).width, 600);
  assert.equal(placeImage({ w: 1000, h: 500 }, { w: 600, h: 600 }, "fill").h, 300);
  assert.equal(placeImage({ w: 1000, h: 500 }, { w: 600, h: 600 }, "zoom").cropped, true);
});
