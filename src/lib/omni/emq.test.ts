import { test } from "node:test";
import assert from "node:assert/strict";
import { generateEmqTips, readyParamCount } from "./emq";
import { computeMixShares } from "./media-mix";

test("tips: no orders gives unknown coverage, no invented scores", () => {
  const t = generateEmqTips({ orders: 0, withEmail: 0, withPhone: 0, withExternalId: 0, pixelKnown: false });
  assert.equal(t.length, 4);
  assert.ok(t.every((x) => x.coveragePct === null && x.level === "unknown"));
});
test("tips: weakest parameter first, coverage computed", () => {
  const t = generateEmqTips({ orders: 100, withEmail: 95, withPhone: 20, withExternalId: 90, pixelKnown: true });
  assert.equal(t[0]!.param, "phone");
  assert.equal(t[0]!.coveragePct, 20);
  assert.equal(readyParamCount(t), 2);
});
test("tips: coverage capped at 100", () => {
  const t = generateEmqTips({ orders: 10, withEmail: 50, withPhone: 0, withExternalId: 0, pixelKnown: false });
  assert.equal(t.find((x) => x.param === "email")!.coveragePct, 100);
});
test("mix: shares sum to ~100 and roas/index computed", () => {
  const m = computeMixShares([
    { key: "META", label: "Meta", spend: 600, revenue: 1200, purchases: 10 },
    { key: "GOOGLE", label: "Google", spend: 400, revenue: 1800, purchases: 12 },
  ]);
  assert.equal(m[0]!.key, "META");
  assert.equal(m[0]!.spendSharePct, 60);
  assert.equal(m[0]!.roas, 2);
  assert.equal(m[1]!.revenueSharePct, 60);
  assert.equal(m[1]!.index, 1.5);
});
test("mix: zero spend is safe", () => {
  const m = computeMixShares([{ key: "A", label: "A", spend: 0, revenue: 0, purchases: 0 }]);
  assert.equal(m[0]!.roas, null);
  assert.equal(m[0]!.index, null);
  assert.deepEqual(computeMixShares([]), []);
});
