import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInsights } from "./insights";

test("flags a ROAS drop as bad news first", () => {
  const r = buildInsights({ current: { meta_roas: 2.0 }, previous: { meta_roas: 2.5 } });
  assert.equal(r[0].id, "move-meta_roas");
  assert.equal(r[0].tone, "bad");
  assert.match(r[0].text, /fell 20%/);
});

test("ignores small changes and shows a steady note", () => {
  const r = buildInsights({ current: { net_sales: 102, orders: 10 }, previous: { net_sales: 100 } });
  assert.deepEqual(r.map((i) => i.id), ["steady"]);
});

test("branding share, COD/RTO and pacing insights; capped at 3", () => {
  const r = buildInsights({
    current: { ad_spend: 100000, branding_spend: 22000, cod_pct: 50, rto_pct: 15, net_sales: 130 },
    previous: { net_sales: 100 },
    pacing: [{ platform: "TOTAL", monthStart: "2026-12-01", spendBudget: 100000, spendToDate: 60000, elapsed: 0.4, projectedSpend: 150000, revenueTarget: null, revenueToDate: 0, projectedRevenue: 0, roasTarget: null, status: "over" }],
  });
  assert.equal(r.length, 3);
  assert.ok(r.some((i) => i.id === "pace-over"));
});

test("empty input gives no insights and never throws", () => {
  assert.deepEqual(buildInsights({ current: {} }), []);
  assert.deepEqual(buildInsights({ current: { a: null } as never }), []);
});
