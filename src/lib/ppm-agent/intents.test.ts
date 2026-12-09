import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAnswer, phrasingMatches, routeIntent, topByRoas, wasted, type ChatData, type ChatProduct } from "./intents";

const p = (id: string, spend: number, revenue: number, orders: number): ChatProduct => ({ id, name: `P${id}`, spend, revenue, orders, roas: spend > 0 ? Math.round((revenue / spend) * 10) / 10 : null });
const data: ChatData = { from: "2026-11-09", to: "2026-12-08", stoploss: { rulesOn: 1, rulesTotal: 2, excluded: 3, pendingApproval: 0, capPct: 10 }, products: [p("a", 1000, 4000, 10), p("b", 2000, 400, 1), p("c", 800, 0, 0), p("d", 100, 900, 3)] };

test("intent routing", () => {
  assert.equal(routeIntent("Which products have the best ROAS?"), "TOP");
  assert.equal(routeIntent("worst products"), "BOTTOM");
  assert.equal(routeIntent("how much money am I wasting"), "WASTED");
  assert.equal(routeIntent("stop-loss status"), "STOPLOSS");
  assert.equal(routeIntent("quick summary"), "SUMMARY");
  assert.equal(routeIntent("tell me a joke"), "UNKNOWN");
  assert.equal(routeIntent(""), "UNKNOWN");
});

test("top ranks by roas and ignores tiny spend", () => {
  assert.deepEqual(topByRoas(data.products).map((x) => x.id), ["a", "b", "c"]);
});

test("wasted spend counts only zero-order products", () => {
  const w = wasted(data.products);
  assert.equal(w.total, 800);
  assert.equal(w.list.length, 1);
});

test("answers use their own evidence", () => {
  for (const i of ["TOP", "BOTTOM", "WASTED", "SUMMARY", "STOPLOSS"] as const) {
    const a = buildAnswer(i, data);
    assert.ok(phrasingMatches(a.text, a.evidence, data), i);
    assert.ok(a.links.length > 0);
  }
  assert.equal(buildAnswer("TOP", { ...data, products: [] }).rows.length, 0);
});

test("phrasing with an invented number is rejected", () => {
  const a = buildAnswer("WASTED", data);
  assert.ok(!phrasingMatches(a.text + " That is 9999 rupees.", a.evidence, data));
});
