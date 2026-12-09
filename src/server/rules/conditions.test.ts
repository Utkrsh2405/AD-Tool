import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, windowDays, metricValue, evaluateCondition, evaluateConditions, hasEnoughData, inCooldown,
  decideBudget, parseWindow, parseConditions, parseScope, type DayMetrics, type RuleCondition,
} from "./conditions";

const TODAY = "2026-03-10";
const day = (offset: number, spend: number, value: number, extra: Partial<DayMetrics> = {}): DayMetrics => ({
  date: addDays(TODAY, -offset), spend, purchaseValue: value, purchases: value > 0 ? 1 : 0,
  impressions: 1000, clicks: 20, frequency: 1.5, ...extra,
});

test("addDays crosses month boundary", () => assert.equal(addDays("2026-03-01", -1), "2026-02-28"));
test("parseWindow variants", () => {
  assert.deepEqual(parseWindow("3d"), { days: 3, consecutive: false });
  assert.deepEqual(parseWindow("consecutive_3d"), { days: 3, consecutive: true });
  assert.equal(parseWindow("0d"), null);
  assert.equal(parseWindow("99d"), null);
  assert.equal(parseWindow("abc"), null);
});
test("windowDays excludes today and fills gaps", () => {
  const w = windowDays([day(0, 999, 0), day(1, 10, 0)], TODAY, 3);
  assert.equal(w.length, 3);
  assert.equal(w[2]?.spend, 10);
  assert.equal(w[0]?.spend, 0);
  assert.ok(!w.some((d) => d.date === TODAY));
});
test("roas null with zero spend", () => assert.equal(metricValue("roas", [day(1, 0, 0)]), null));
test("roas aggregate", () => assert.equal(metricValue("roas", [day(1, 100, 200), day(2, 100, 400)]), 3));
test("cpa null without purchases", () => assert.equal(metricValue("cpa", [day(1, 100, 0)]), null));
test("cpa value", () => assert.equal(metricValue("cpa", [day(1, 100, 500)]), 100));
test("ctr percent", () => assert.equal(metricValue("ctr", [day(1, 1, 0)]), 2));
test("frequency weighted", () => {
  const v = metricValue("frequency", [day(1, 1, 0, { impressions: 1000, frequency: 1 }), day(2, 1, 0, { impressions: 3000, frequency: 2 })]);
  assert.equal(v, 1.75);
});

const lose: RuleCondition[] = [
  { metric: "spend", op: ">", value: 2000, window: "3d" },
  { metric: "roas", op: "<", value: 1.5, window: "3d" },
];
test("pause losers matches", () => {
  const rows = [day(1, 1000, 500), day(2, 1000, 500), day(3, 1000, 500)];
  assert.equal(evaluateConditions(lose, rows, TODAY).pass, true);
});
test("pause losers fails when roas is good", () => {
  const rows = [day(1, 1000, 3000), day(2, 1000, 3000), day(3, 1000, 3000)];
  assert.equal(evaluateConditions(lose, rows, TODAY).pass, false);
});
test("pause losers fails when spend too low", () => {
  assert.equal(evaluateConditions(lose, [day(1, 100, 0)], TODAY).pass, false);
});
test("empty conditions never match", () => assert.equal(evaluateConditions([], [], TODAY).pass, false));
test("operator boundaries", () => {
  const rows = [day(1, 100, 0)];
  assert.equal(evaluateCondition({ metric: "spend", op: ">", value: 100, window: "1d" }, rows, TODAY).pass, false);
  assert.equal(evaluateCondition({ metric: "spend", op: ">=", value: 100, window: "1d" }, rows, TODAY).pass, true);
  assert.equal(evaluateCondition({ metric: "spend", op: "<=", value: 100, window: "1d" }, rows, TODAY).pass, true);
});

const scale: RuleCondition = { metric: "roas", op: ">", value: 3, window: "consecutive_3d" };
test("consecutive: all three days above", () => {
  assert.equal(evaluateCondition(scale, [day(1, 100, 400), day(2, 100, 350), day(3, 100, 500)], TODAY).pass, true);
});
test("consecutive: one weak day breaks it even if average is high", () => {
  const rows = [day(1, 100, 900), day(2, 100, 200), day(3, 100, 900)];
  assert.equal(evaluateCondition(scale, rows, TODAY).pass, false);
  assert.equal(evaluateCondition({ ...scale, window: "3d" }, rows, TODAY).pass, true);
});
test("consecutive: missing day fails", () => {
  assert.equal(evaluateCondition(scale, [day(1, 100, 400), day(3, 100, 400)], TODAY).pass, false);
});
test("consecutive flag equals prefix form", () => {
  const rows = [day(1, 100, 400), day(2, 100, 400), day(3, 100, 400)];
  assert.equal(evaluateCondition({ ...scale, window: "3d", consecutive: true }, rows, TODAY).pass, true);
});
test("invalid window never passes", () => assert.equal(evaluateCondition({ ...scale, window: "x" }, [], TODAY).pass, false));

test("min-data guard", () => {
  const rows = [day(1, 300, 0), day(2, 300, 0)];
  assert.equal(hasEnoughData(lose, rows, TODAY, 500), true);
  assert.equal(hasEnoughData(lose, rows, TODAY, 700), false);
});

test("cooldown", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  assert.equal(inCooldown(null, 24, now), false);
  assert.equal(inCooldown(new Date("2026-03-10T00:00:00Z"), 24, now), true);
  assert.equal(inCooldown(new Date("2026-03-09T12:00:00Z"), 24, now), false);
});

test("budget +20% within cap", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 1000, maxBudgetCap: 5000 });
  assert.deepEqual(d, { ok: true, newBudget: 1200, clamped: false });
});
test("budget clamped to maxBudgetCap", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 1000, maxBudgetCap: 1100 });
  assert.deepEqual(d, { ok: true, newBudget: 1100, clamped: true });
});
test("budget at cap refuses", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 1100, maxBudgetCap: 1100 });
  assert.equal(d.ok, false);
});
test(">50% increase refused without cap", () => {
  assert.equal(decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 80, current: 1000 }).ok, false);
});
test(">50% increase allowed with cap, clamped", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 80, current: 1000, maxBudgetCap: 1500 });
  assert.deepEqual(d, { ok: true, newBudget: 1500, clamped: true });
});
test("hard cap applies even with larger rule cap", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 95000, maxBudgetCap: 500000, hardCap: 100000 });
  assert.deepEqual(d, { ok: true, newBudget: 100000, clamped: true });
});
test("decrease works and ignores cap", () => {
  const d = decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 25, current: 2000 });
  assert.deepEqual(d, { ok: true, newBudget: 1500, clamped: false });
});
test("decrease 100% refused", () => assert.equal(decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 100, current: 500 }).ok, false));
test("no current budget refused (CBO ad set)", () => assert.equal(decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 10, current: null }).ok, false));
test("SET_BUDGET above hard cap clamps", () => {
  const d = decideBudget({ actionType: "SET_BUDGET", actionValue: 500000, current: 1000, maxBudgetCap: 200000 });
  assert.equal(d.ok && d.newBudget, 100000);
});

test("parseConditions drops junk", () => {
  const c = parseConditions([{ metric: "roas", op: "<", value: 2, window: "3d" }, { metric: "bogus", op: "<", value: 1, window: "3d" }, { metric: "spend", op: "~", value: 1, window: "3d" }, null]);
  assert.equal(c.length, 1);
});
test("parseScope defaults to ADSET", () => assert.equal(parseScope(null).level, "ADSET"));
