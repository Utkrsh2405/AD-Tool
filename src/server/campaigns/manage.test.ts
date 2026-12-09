import test from "node:test";
import assert from "node:assert/strict";
import { budgetIncreasePct, isLargeIncrease, exceedsCap, isValidMoney, checkBudgetChange, maxDailyBudgetInr } from "./guards";

test("increase pct", () => {
  assert.equal(budgetIncreasePct(1000, 1500), 50);
  assert.equal(budgetIncreasePct(1000, 500), -50);
  assert.equal(budgetIncreasePct(null, 500), null);
  assert.equal(budgetIncreasePct(0, 500), null);
});
test("large increase boundary is strictly > 50%", () => {
  assert.equal(isLargeIncrease(1000, 1500), false);
  assert.equal(isLargeIncrease(1000, 1501), true);
  assert.equal(isLargeIncrease(null, 99999), false);
});
test("cap", () => {
  assert.equal(exceedsCap(100000, 100000), false);
  assert.equal(exceedsCap(100001, 100000), true);
  assert.equal(maxDailyBudgetInr("abc"), 100000);
  assert.equal(maxDailyBudgetInr("5000"), 5000);
  assert.equal(maxDailyBudgetInr("-1"), 100000);
});
test("money validation", () => {
  assert.equal(isValidMoney(100.5), true);
  assert.equal(isValidMoney(0), false);
  assert.equal(isValidMoney(-5), false);
  assert.equal(isValidMoney(NaN), false);
  assert.equal(isValidMoney(10.123), false);
  assert.equal(isValidMoney("10"), false);
});
test("manual large increase needs confirmation, then passes", () => {
  const d = checkBudgetChange({ before: 1000, after: 2000, hardCap: 100000 });
  assert.ok(!d.ok && "needsConfirmation" in d);
  assert.deepEqual(checkBudgetChange({ before: 1000, after: 2000, confirmedLargeIncrease: true, hardCap: 100000 }), { ok: true });
});
test("hard cap refuses even when confirmed", () => {
  const d = checkBudgetChange({ before: 90000, after: 120000, confirmedLargeIncrease: true, hardCap: 100000 });
  assert.ok(!d.ok && "error" in d);
});
test("automation: large increase refused without rule cap", () => {
  const d = checkBudgetChange({ before: 1000, after: 2000, automated: true, hardCap: 100000 });
  assert.ok(!d.ok && "error" in d);
});
test("automation: large increase ok under rule cap, refused above", () => {
  assert.deepEqual(checkBudgetChange({ before: 1000, after: 2000, automated: true, ruleMaxBudgetCap: 3000, hardCap: 100000 }), { ok: true });
  const d = checkBudgetChange({ before: 1000, after: 4000, automated: true, ruleMaxBudgetCap: 3000, hardCap: 100000 });
  assert.ok(!d.ok && "error" in d);
});
test("small increases and decreases pass", () => {
  assert.deepEqual(checkBudgetChange({ before: 1000, after: 1200, automated: true, hardCap: 100000 }), { ok: true });
  assert.deepEqual(checkBudgetChange({ before: 1000, after: 200, hardCap: 100000 }), { ok: true });
});
test("invalid amount rejected", () => {
  const d = checkBudgetChange({ before: 1000, after: -1 });
  assert.ok(!d.ok && "error" in d);
});
