import { test } from "node:test";
import assert from "node:assert/strict";
import { decorate, insightLine, isWasted, parseWastedThreshold } from "./analyze";

const raw = (k: string, spend: number, conv: number, rev = conv * 1000) => ({ platform: "META" as const, key: k, label: k, spend, impressions: 1000, clicks: 20, conversions: conv, revenue: rev });

test("wasted needs spend above threshold and zero conversions", () => {
  assert.equal(isWasted({ spend: 600, conversions: 0 }, 500), true);
  assert.equal(isWasted({ spend: 500, conversions: 0 }, 500), false);
  assert.equal(isWasted({ spend: 900, conversions: 1 }, 500), false);
});
test("metrics and null guards", () => {
  const [a, b] = decorate([raw("a", 1000, 2), raw("b", 0, 0)], 500);
  assert.equal(a.roas, 2); assert.equal(a.cpa, 500); assert.equal(a.ctr, 0.02);
  assert.equal(b.roas, null); assert.equal(b.cpa, null);
});
test("threshold parsing falls back", () => {
  assert.equal(parseWastedThreshold("abc"), 500); assert.equal(parseWastedThreshold("250"), 250); assert.equal(parseWastedThreshold("-5"), 500);
  assert.equal(parseWastedThreshold(undefined), 500);
});
test("insight line", () => {
  const rows = decorate([raw("good", 2000, 4), raw("bad", 800, 0)], 500);
  const t = insightLine("AUDIENCE", rows, 500);
  assert.match(t, /good/); assert.match(t, /1 audience group spent/);
  assert.equal(insightLine("REGION", [], 500), "No region spend in this period.");
});
