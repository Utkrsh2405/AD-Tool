import { test } from "node:test";
import assert from "node:assert/strict";
import { ORG_SETTINGS_DEFAULTS, applyPatch, parseStored } from "./schema";

test("defaults", () => {
  assert.equal(ORG_SETTINGS_DEFAULTS.ai.monthlyCapInr, 500);
  assert.equal(ORG_SETTINGS_DEFAULTS.reportCurrency, "INR");
  assert.equal(parseStored(null).attributionWindow, "7d_click_1d_view");
});

test("deep merge keeps siblings", () => {
  const n = applyPatch(ORG_SETTINGS_DEFAULTS, { ai: { monthlyCapInr: 900 }, creativeAutomation: { pauseOutOfStockAds: true } });
  assert.equal(n.ai.monthlyCapInr, 900);
  assert.equal(n.creativeAutomation.pauseOutOfStockAds, true);
  assert.equal(n.creativeAutomation.autoPriceUpdate, false);
  assert.equal(n.quadrants.roasHigh, 3);
});

test("invalid patch throws; bad stored data falls back", () => {
  assert.throws(() => applyPatch(ORG_SETTINGS_DEFAULTS, { ai: { monthlyCapInr: -1 } }));
  assert.throws(() => applyPatch(ORG_SETTINGS_DEFAULTS, { reportCurrency: "EUR" }));
  assert.equal(parseStored({ ai: { monthlyCapInr: "x" } }).ai.monthlyCapInr, 500);
});
