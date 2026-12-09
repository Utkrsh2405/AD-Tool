import test from "node:test";
import assert from "node:assert/strict";
import { adGroup, statusTab, withUtm, previewBulk, statusCounts, matches, roas, type AdListRow } from "./ads-model";

const row = (o: Partial<AdListRow> = {}): AdListRow => ({
  id: "1", externalId: "e1", platform: "META", name: "Ad one", status: "ACTIVE", kind: "IMAGE", thumbnailUrl: null, primaryText: null,
  headline: null, cta: null, landingUrl: "https://shop.in/p?x=1", campaignName: "C", firstSeenAt: null,
  spend: 100, impressions: 1000, clicks: 20, purchaseValue: 250, canWrite: true, ...o,
});

test("kind mapping", () => {
  assert.equal(adGroup("IMAGE"), "custom"); assert.equal(adGroup("VIDEO"), "custom"); assert.equal(adGroup(null), "custom");
  assert.equal(adGroup("CAROUSEL"), "smart"); assert.equal(adGroup("CATALOG"), "dynamic");
});
test("status tabs", () => {
  assert.equal(statusTab("DISAPPROVED"), "rejected"); assert.equal(statusTab("UNKNOWN"), null);
  const c = statusCounts([row(), row({ status: "PAUSED" }), row({ status: "UNKNOWN" })]);
  assert.deepEqual([c.all, c.active, c.paused, c.pending], [3, 1, 1, 0]);
});
test("utm keeps existing params", () => {
  const u = withUtm("https://shop.in/p?x=1", { source: "meta", campaign: "diwali" })!;
  assert.match(u, /x=1/); assert.match(u, /utm_source=meta/); assert.match(u, /utm_campaign=diwali/);
  assert.equal(withUtm("javascript:alert(1)", { source: "a" }), null);
});
test("bulk preview", () => {
  const p = previewBulk([row(), row({ id: "2", status: "PAUSED" })], { type: "status", status: "PAUSED" });
  assert.ok(p[0].after === "Paused" && !p[0].skip); assert.ok(p[1].skip);
  assert.equal(previewBulk([row()], { type: "prefix", prefix: "[Q4]" })[0].after, "[Q4] Ad one");
});
test("roas filter", () => {
  assert.equal(roas(row()), 2.5);
  assert.ok(matches(row(), { roas: "above2" }, new Date())); assert.ok(!matches(row(), { roas: "below1" }, new Date()));
});
