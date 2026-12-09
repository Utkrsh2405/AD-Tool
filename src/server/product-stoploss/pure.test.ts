import test from "node:test";
import assert from "node:assert/strict";
import { capCount, evaluateProduct, parseConfig, planWithinCap, runLogCsv, type ProductData, type StoplossConfig } from "./pure";

const today = "2026-12-07";
const DAYS = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
const prod = (spend: number, revenue: number, site = 0, stock = 10): ProductData => ({
  id: "p", title: "Kurta", stock,
  days: DAYS.map((date) => ({ date, spend: spend / 7, revenue: revenue / 7, orders: 0, site: site / 7 })),
});
const cfg: StoplossConfig = {
  kind: "stoploss", action: "EXCLUDE",
  exclude: [{ metric: "roas", op: "lt", value: 1, windowDays: 7 }, { metric: "spend", op: "gte", value: 1000, windowDays: 7 }],
  keep: [{ metric: "websiteRevenue", op: "gte", value: 5000, windowDays: 7 }],
};

test("excludes low ROAS with enough spend", () => {
  const e = evaluateProduct(cfg, prod(2000, 500), today);
  assert.equal(e.match, true);
  assert.equal(e.savedEstimate, 2000);
});
test("keep rule protects the product", () => {
  const e = evaluateProduct(cfg, prod(2000, 500, 8000), today);
  assert.equal(e.match, false);
  assert.ok(e.keptBy);
});
test("no spend means no judgement", () => {
  const c: StoplossConfig = { ...cfg, exclude: [{ metric: "revenue", op: "lt", value: 10, windowDays: 7 }] };
  assert.equal(evaluateProduct(c, prod(0, 0), today).match, false);
});
test("good ROAS is not excluded", () => assert.equal(evaluateProduct(cfg, prod(2000, 9000), today).match, false));
test("cap math", () => {
  assert.equal(capCount(10, 50), 5);
  assert.equal(capCount(10, 5), 1);
  assert.equal(capCount(0, 50), 0);
  assert.equal(capCount(100, 7), 7);
});
test("plan respects cap and prefers biggest spend", () => {
  const c = [{ productId: "a", spend7d: 10, savedEstimate: 10 }, { productId: "b", spend7d: 50, savedEstimate: 50 }, { productId: "c", spend7d: 30, savedEstimate: 30 }];
  assert.deepEqual(planWithinCap(c, 1, 3).take.map((x) => x.productId), ["b", "c"]);
  assert.equal(planWithinCap(c, 5, 3).take.length, 0);
});
test("parseConfig drops junk", () => {
  assert.equal(parseConfig([{ metric: "roas" }]).exclude.length, 0);
  assert.equal(parseConfig({ exclude: [{ metric: "evil", op: "gt", value: 1 }, { metric: "roas", op: "lt", value: 1, windowDays: 99 }] }).exclude[0].windowDays, 7);
});
test("csv escapes", () => {
  const csv = runLogCsv([{ at: new Date("2026-12-01T00:00:00Z"), rule: "R", product: 'A "b", c', status: "APPLIED", message: "", savedEstimate: 100, reasons: "x" }]);
  assert.ok(csv.includes('"A ""b"", c"'));
});
