import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SUMS, addSums, toMetrics, parseListQuery, selectPage, tabCounts, durationBucket, type ListableCampaign } from "./metrics";

const mk = (name: string, status: string, spend: number, roas: number | null, extra: Partial<ListableCampaign> = {}): ListableCampaign => nullRoas(roas, {
  name, platform: "META", status, bucket: "PERFORMANCE", objective: "OUTCOME_SALES", startTime: null, owners: [], budget: 1000, targetRoas: null,
  m: toMetrics({ ...EMPTY_SUMS, spend, impressions: 1000, clicks: 20, purchaseValue: roas == null ? 0 : spend * roas, purchases: roas ? 2 : 0 }), ...extra,
});
const nullRoas = (r: number | null, c: ListableCampaign): ListableCampaign => (r == null ? { ...c, m: { ...c.m, roas: null } } : c);
const now = new Date("2026-12-07T00:00:00Z");

test("toMetrics derives ratios and nulls", () => {
  const m = toMetrics({ ...EMPTY_SUMS, spend: 100, impressions: 1000, clicks: 25, purchases: 2, purchaseValue: 300, freqWeighted: 1800, freqImpressions: 1000 });
  assert.equal(m.ctr, 2.5); assert.equal(m.roas, 3); assert.equal(m.cpa, 50); assert.equal(m.frequency, 1.8); assert.equal(m.cartAdds, null);
  assert.equal(toMetrics(EMPTY_SUMS).roas, null);
  // Impressions without frequency (e.g. Google) must not dilute the weighted average.
  assert.equal(toMetrics({ ...EMPTY_SUMS, impressions: 3000, freqWeighted: 1800, freqImpressions: 1000 }).frequency, 1.8);
  assert.equal(addSums(EMPTY_SUMS, { ...EMPTY_SUMS, spend: 5 }).spend, 5);
});
test("parseListQuery sanitises", () => {
  const q = parseListQuery({ platform: "meta", tab: "bogus", page: "-3", dir: "asc", minSpend: "abc" });
  assert.equal(q.platform, "META"); assert.equal(q.tab, "all"); assert.equal(q.page, 0); assert.equal(q.desc, false); assert.equal(q.minSpend, null);
});
test("tab counts ignore the tab but honour other filters", () => {
  const all = [mk("a", "ACTIVE", 10, 2), mk("b", "PAUSED", 20, 1), mk("c", "ACTIVE", 5, 3, { platform: "GOOGLE" })];
  assert.deepEqual(tabCounts(all, parseListQuery({ tab: "paused" }), now), { all: 3, active: 2, paused: 1 });
  assert.deepEqual(tabCounts(all, parseListQuery({ platform: "GOOGLE" }), now), { all: 1, active: 1, paused: 0 });
});
test("sort puts nulls last and pages", () => {
  const all = [mk("a", "ACTIVE", 10, null), mk("b", "ACTIVE", 20, 1), mk("c", "ACTIVE", 5, 3)];
  assert.deepEqual(selectPage(all, parseListQuery({ sort: "roas" }), now).rows.map((r) => r.name), ["c", "b", "a"]);
  assert.deepEqual(selectPage(all, parseListQuery({ sort: "roas", dir: "asc" }), now).rows.map((r) => r.name), ["b", "c", "a"]);
  assert.equal(selectPage(all, parseListQuery({ page: "9" }), now).page, 0);
});
test("filters: roas band, owner, duration", () => {
  const all = [mk("a", "ACTIVE", 10, 0.5, { owners: ["Asha"], startTime: new Date("2026-12-05") }), mk("b", "ACTIVE", 10, 2.5)];
  assert.deepEqual(selectPage(all, parseListQuery({ roas: "below1" }), now).rows.map((r) => r.name), ["a"]);
  assert.deepEqual(selectPage(all, parseListQuery({ owner: "Asha" }), now).rows.map((r) => r.name), ["a"]);
  assert.deepEqual(selectPage(all, parseListQuery({ duration: "new" }), now).rows.map((r) => r.name), ["a"]);
  assert.equal(durationBucket(new Date("2026-01-01"), now), "old");
});
