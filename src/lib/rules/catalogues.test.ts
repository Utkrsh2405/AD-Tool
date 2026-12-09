import { test } from "node:test";
import assert from "node:assert/strict";
import { METRIC_CATALOGUE, describeCondition, getMetric, validateCondition, type RuleEntityType } from "./catalogues";

test("every entity has unique metric keys", () => {
  for (const e of Object.keys(METRIC_CATALOGUE) as RuleEntityType[]) {
    const keys = METRIC_CATALOGUE[e].map((m) => m.key);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(keys.length > 0);
  }
});

test("product catalogue has the spec metrics", () => {
  for (const k of ["spend", "roas", "revenue", "orders", "stock"]) assert.ok(getMetric("PRODUCT", k), k);
  assert.equal(getMetric("PRODUCT", "stock")?.windows.length, 0);
});

test("validation", () => {
  assert.deepEqual(validateCondition("PRODUCT", { metric: "roas", op: "lt", value: 1.5, windowDays: 7 }), []);
  assert.ok(validateCondition("PRODUCT", { metric: "hookRate", op: "lt", value: 1 }).length > 0);
  assert.ok(validateCondition("PRODUCT", { metric: "stock", op: "eq", value: 0, windowDays: 7 }).length > 0);
  assert.ok(validateCondition("PRODUCT", { metric: "roas", op: "lt", value: 1, windowDays: 5 }).length > 0);
  assert.ok(validateCondition("PRODUCT", { metric: "roas", op: "lt", value: NaN }).length > 0);
});

test("describe", () => {
  assert.equal(describeCondition("PRODUCT", { metric: "roas", op: "lt", value: 1.5, windowDays: 7 }), "ROAS in the last 7 days is less than 1.5");
});
