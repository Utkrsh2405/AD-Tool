import test from "node:test";
import assert from "node:assert/strict";
import { filtersOf, parseAnalyticsParams, viewSpendOnly } from "./params";

test("defaults come from the canned view", () => {
  const p = parseAnalyticsParams({});
  assert.equal(p.view, "all");
  assert.equal(p.by, "product");
  assert.equal(p.sort, "spend");
  assert.equal(p.dir, "desc");
  const l = parseAnalyticsParams({ view: "lagging-categories" });
  assert.equal(l.by, "category");
  assert.equal(l.sort, "roas");
  assert.equal(l.dir, "asc");
  assert.ok(viewSpendOnly("lagging-categories"));
  assert.ok(!viewSpendOnly("all"));
});

test("invalid params fall back safely", () => {
  const p = parseAnalyticsParams({ by: "nope", sort: "drop table", page: "-3", size: "9999", minSpend: "abc", stock: "maybe", platform: "TIKTOK" });
  assert.equal(p.by, "product");
  assert.equal(p.sort, "spend");
  assert.equal(p.page, 1);
  assert.equal(p.pageSize, 50);
  assert.equal(p.minSpend, undefined);
  assert.equal(p.stock, undefined);
  assert.equal(p.platform, undefined);
});

test("filters round-trip into a saved summary", () => {
  const p = parseAnalyticsParams({ q: "kurta", platform: "META", minRoas: "2", maxSpend: "5000" });
  assert.deepEqual(filtersOf(p), { q: "kurta", platform: "META", minRoas: 2, maxSpend: 5000 });
});

test("quadrant param is validated and kept in the saved summary", () => {
  assert.equal(parseAnalyticsParams({ quadrant: "BEST_PERFORMERS" }).quadrant, "BEST_PERFORMERS");
  assert.equal(parseAnalyticsParams({ quadrant: "constructor" }).quadrant, undefined);
  assert.equal(parseAnalyticsParams({ quadrant: "nope" }).quadrant, undefined);
  assert.deepEqual(filtersOf(parseAnalyticsParams({ quadrant: "POOR_PERFORMERS" })), { quadrant: "POOR_PERFORMERS" });
});
