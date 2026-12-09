import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyQuadrants, heroProducts, median, outOfStockWithRevenue, roasOf, stockDonut, wastedSpend, zeroRevenueProducts, type ProductMetric } from "./quadrants";
import { allocateSpend, unattributedSpend } from "./allocation";

const p = (id: string, spend: number, revenue: number, orders = revenue > 0 ? 1 : 0, stock?: number): ProductMetric => ({ id, spend, revenue, orders, stock });

test("median and roas", () => {
  assert.equal(median([]), 0);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(roasOf(0, 100), null);
  assert.equal(roasOf(100, 300), 3);
});

test("quadrants split on median spend and roas target", () => {
  const list = [p("a", 1000, 4000), p("b", 1000, 1000), p("c", 100, 500), p("d", 100, 50), p("z", 0, 0)];
  const r = classifyQuadrants(list);
  assert.equal(r.spendSplit, 550);
  assert.equal(r.byProduct.a, "BEST_PERFORMERS");
  assert.equal(r.byProduct.b, "POOR_PERFORMERS");
  assert.equal(r.byProduct.c, "HIGH_GROWTH_POTENTIAL");
  assert.equal(r.byProduct.d, "LOW_VISIBILITY");
  assert.deepEqual(r.unclassified, ["z"]);
  assert.equal(r.buckets.BEST_PERFORMERS.roas, 4);
  assert.equal(r.buckets.LOW_VISIBILITY.count, 1);
});

test("fixed thresholds, boundaries are inclusive", () => {
  const r = classifyQuadrants([p("a", 500, 1000), p("b", 499, 998)], { spendSplit: 500, roasTarget: 2 });
  assert.equal(r.byProduct.a, "BEST_PERFORMERS");
  assert.equal(r.byProduct.b, "HIGH_GROWTH_POTENTIAL");
  assert.deepEqual(classifyQuadrants([]).unclassified, []);
});

test("wasted spend = spend with zero purchases in window", () => {
  const w = wastedSpend([p("a", 100, 0, 0), p("b", 50, 0, 0), p("c", 500, 900, 3), p("d", 0, 0, 0)]);
  assert.equal(w.total, 150);
  assert.deepEqual(w.products.map((x) => x.id), ["a", "b"]);
});

test("hero, zero-revenue, oos-with-revenue", () => {
  const list = [p("a", 100, 900, 3, 0), p("b", 100, 300, 1, 10), p("c", 100, 100, 1, 0), p("d", 90, 0, 0, 5), p("e", 0, 400, 2, 0)];
  assert.deepEqual(heroProducts(list, { roasTarget: 2 }).map((x) => x.id), ["a", "b"]);
  assert.deepEqual(heroProducts(list, { limit: 1 }).map((x) => x.id), ["a"]);
  assert.deepEqual(zeroRevenueProducts(list).map((x) => x.id), ["d"]);
  assert.deepEqual(outOfStockWithRevenue(list).map((x) => x.id), ["a", "e", "c"]);
  assert.equal(outOfStockWithRevenue([p("u", 1, 5)]).length, 0);
});

test("stock donut", () => {
  const d = stockDonut([p("a", 0, 0, 0, 0), p("b", 0, 0, 0, 3), p("c", 0, 0, 0, 50), p("d", 0, 0, 0)]);
  assert.deepEqual(d, { inStock: 1, low: 1, outOfStock: 1, unknown: 1, total: 4 });
});

test("allocation sums exactly and only to weighted products", () => {
  const a = allocateSpend(100, { x: 1, y: 1, z: 1 });
  const sum = Object.values(a).reduce((s, v) => s + Math.round(v * 100), 0);
  assert.equal(sum, 10000);
  assert.deepEqual(allocateSpend(10, { x: 3, y: 0, z: 1 }), { x: 7.5, z: 2.5 });
  assert.deepEqual(allocateSpend(10, {}), {});
  assert.deepEqual(allocateSpend(0, { x: 1 }), {});
  assert.deepEqual(allocateSpend(0.01, { x: 1, y: 1 }), { x: 0.01 });
  assert.equal(unattributedSpend(100, 130), 0);
  assert.equal(unattributedSpend(100, 40.5), 59.5);
});

test("wastedSpend ignores products that earned revenue even with rounded-down orders", () => {
  const w = wastedSpend([p("g", 3000, 1200, 0), p("z", 100, 0, 0)]);
  assert.deepEqual(w.products.map((x) => x.id), ["z"]);
});
