import test from "node:test";
import assert from "node:assert/strict";
import { buildWidgetData, pct, quadrantCards, quadrantTrend, weekStart, type WidgetProduct } from "./dashboard-widgets";

const P = (id: string, spend: number, revenue: number, orders: number, stock: number): WidgetProduct => ({ id, title: `T-${id}`, sku: `SKU-${id}`, spend, revenue, orders, stock });

test("weekStart returns Monday", () => {
  assert.equal(weekStart("2026-12-06"), "2026-11-30"); // Sunday
  assert.equal(weekStart("2026-12-07"), "2026-12-07"); // Monday
});

test("pct rounds to one decimal and guards zero", () => {
  assert.equal(pct(1, 3), 33.3);
  assert.equal(pct(1, 0), 0);
});

test("quadrant shares sum to ~100 and counts sum to classified", () => {
  const ps = [P("a", 100, 400, 4, 5), P("b", 10, 50, 1, 5), P("c", 10, 5, 1, 5), P("d", 200, 100, 1, 5), P("e", 0, 0, 0, 5)];
  const q = quadrantCards(ps);
  assert.equal(q.classified, 4);
  assert.equal(q.cards.reduce((s, c) => s + c.count, 0), 4);
  assert.ok(Math.abs(q.cards.reduce((s, c) => s + c.sharePct, 0) - 100) < 0.5);
});

test("quadrantTrend buckets by week and limits weeks", () => {
  const facts = [
    { productId: "a", date: "2026-11-23", spend: 10, revenue: 50, orders: 1 },
    { productId: "a", date: "2026-11-30", spend: 10, revenue: 0, orders: 0 },
  ];
  const t = quadrantTrend(facts);
  assert.equal(t.length, 2);
  assert.equal(t[0].weekStart, "2026-11-23");
  assert.equal(quadrantTrend(facts, 1).length, 1);
});

test("buildWidgetData: stop loss, stock and catalog split", () => {
  const ps = [P("a", 500, 0, 0, 3), P("b", 300, 0, 0, 3), P("c", 100, 900, 9, 0), P("d", 50, 0, 0, 3), P("e", 40, 0, 0, 3)];
  const d = buildWidgetData({
    range: { from: "2026-12-01", to: "2026-12-03" }, products: ps, daily: [],
    catalogDaily: [{ date: "2026-12-01", platform: "META", spend: 100 }, { date: "2026-12-02", platform: "GOOGLE", spend: 50 }],
    previousCatalog: null, hasEstimated: true,
  });
  assert.equal(d.stopLoss.total, 890);
  assert.deepEqual(d.stopLoss.top.map((x) => x.id), ["a", "b", "d"]);
  assert.equal(d.stock.outOfStock, 1);
  assert.equal(d.stock.outPct, 20);
  assert.equal(d.stock.topOut[0].id, "c");
  assert.deepEqual(d.catalog.spark, [100, 50, 0]);
  assert.equal(d.catalog.total, 150);
  assert.equal(d.zero.count, 4);
  assert.equal(d.hero.rows[0].id, "c");
});
