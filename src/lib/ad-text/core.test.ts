import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSuggestions, pickWinner, rotationCsv, rotationShares, validateSet, validateVariant } from "./core";

test("google limits are hard", () => {
  assert.equal(validateVariant("GOOGLE", { headline: "x".repeat(30), body: "y".repeat(90) }).length, 0);
  assert.ok(validateVariant("GOOGLE", { headline: "x".repeat(31), body: "ok" }).some((i) => i.level === "error"));
  assert.ok(validateVariant("GOOGLE", { headline: "ok", body: "y".repeat(91) }).some((i) => i.level === "error"));
  assert.ok(validateVariant("GOOGLE", { headline: "Buy now!", body: "ok" }).some((i) => i.level === "error"));
  assert.ok(validateVariant("GOOGLE", { headline: " ", body: "ok" }).some((i) => i.message.includes("empty")));
});

test("meta limits are recommendations", () => {
  const w = validateVariant("META", { headline: "x".repeat(41), body: "y".repeat(126) });
  assert.equal(w.length, 2);
  assert.ok(w.every((i) => i.level === "warning"));
  assert.equal(validateVariant("META", { headline: "x".repeat(40), body: "y".repeat(125) }).length, 0);
  assert.ok(validateVariant("META", { headline: "ok", body: "y".repeat(2201) }).some((i) => i.level === "error"));
});

test("set needs 2 to 6 distinct variants", () => {
  const v = (h: string) => ({ headline: h, body: "Great kurtas" });
  assert.equal(validateSet("META", [v("A")]).ok, false);
  assert.equal(validateSet("META", [v("A"), v("B")]).ok, true);
  assert.equal(validateSet("META", [v("A"), v("a")]).ok, false);
  assert.equal(validateSet("META", ["1", "2", "3", "4", "5", "6", "7"].map(v)).ok, false);
});

test("shares add up to 100", () => {
  assert.deepEqual(rotationShares("EVEN", 3), [34, 33, 33]);
  assert.deepEqual(rotationShares("EVEN", 4), [25, 25, 25, 25]);
  assert.deepEqual(rotationShares("WEIGHTED", 2, [3, 1]), [75, 25]);
  assert.deepEqual(rotationShares("WEIGHTED", 2, [0, 0]), [50, 50]);
  for (const n of [2, 3, 5, 6]) assert.equal(rotationShares("EVEN", n).reduce((a, b) => a + b, 0), 100);
});

test("winner needs enough data and no tie", () => {
  assert.equal(pickWinner([{ impressions: 500, clicks: 50 }, { impressions: 5000, clicks: 10 }]), null);
  assert.equal(pickWinner([{ impressions: 2000, clicks: 20 }, { impressions: 2000, clicks: 60 }]), 1);
  assert.equal(pickWinner([{ impressions: 2000, clicks: 20 }, { impressions: 2000, clicks: 20 }]), null);
});

test("suggestions are filtered and csv is safe", () => {
  const out = filterSuggestions("GOOGLE", [{ headline: "Shop kurtas", body: "ok" }, { headline: "x".repeat(40), body: "bad" }, { headline: "Shop kurtas", body: "ok" }]);
  assert.equal(out.length, 1);
  const csv = rotationCsv({ platform: "GOOGLE", campaignExtId: "1", campaignName: "=cmd", variants: out, strategy: "EVEN", frequency: "WEEKLY", testDays: 7, weights: [] });
  assert.match(csv, /'=cmd/);
});
