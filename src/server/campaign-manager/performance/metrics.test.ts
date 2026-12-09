import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTraffic, normalizeCampaignKey, creativeBucket, emptySums, normalizeState, parsePlatform, toMetricRow, utmPlatform } from "./metrics";

test("utm source maps to platform", () => {
  assert.equal(utmPlatform("Facebook"), "META");
  assert.equal(utmPlatform("ig"), "META");
  assert.equal(utmPlatform("google"), "GOOGLE");
  assert.equal(utmPlatform("newsletter"), null);
  assert.equal(utmPlatform(""), null);
});
test("traffic classification", () => {
  assert.equal(classifyTraffic("facebook", "cpc"), "META_PAID");
  assert.equal(classifyTraffic("facebook", "organic"), "OTHER_TAGGED");
  assert.equal(classifyTraffic(null, null), "UNTAGGED");
});
test("creative buckets", () => {
  assert.equal(creativeBucket("CATALOG"), "Smart Carousel");
  assert.equal(creativeBucket("video"), "Video");
  assert.equal(creativeBucket("IMAGE"), "Newsfeed");
  assert.equal(creativeBucket(null), "Other");
});
test("metric row derivations and zero guards", () => {
  const s = { ...emptySums(), spend: 1000, impressions: 10000, clicks: 200, purchases: 5, purchaseValue: 4000 };
  const r = toMetricRow({ key: "a", name: "A" }, s, { orders: 4, newCustomers: 2, revenue: 3000 });
  assert.equal(r.ctr, 0.02); assert.equal(r.cpc, 5); assert.equal(r.roas, 4); assert.equal(r.ncac, 500); assert.equal(r.attrReturning, 2);
  const z = toMetricRow({ key: "z", name: "Z" }, emptySums(), { orders: 0, newCustomers: 0, revenue: 0 });
  assert.equal(z.ctr, null); assert.equal(z.ncac, null);
  assert.equal(toMetricRow({ key: "n", name: "N" }, s).ncac, null);
});
test("helpers", () => {
  assert.equal(normalizeState("tamil nadu"), "Tamil Nadu");
  assert.equal(normalizeState(null), "Unknown");
  assert.equal(parsePlatform("GOOGLE"), "GOOGLE");
  assert.equal(parsePlatform(undefined), "META");
});
test("campaign name matches its UTM slug", () => {
  assert.equal(normalizeCampaignKey("Prospecting | Broad | Kurta Sets"), "prospecting_broad_kurta_sets");
  assert.equal(normalizeCampaignKey("Search | Non-Brand | Kurta & Sarees"), "search_non_brand_kurta_sarees");
  assert.equal(normalizeCampaignKey(null), "");
  const z = toMetricRow({ key: "z", name: "Z" }, { ...emptySums(), spend: 100 }, { orders: 0, newCustomers: 0, revenue: 0 });
  assert.equal(z.attrRoas, null);
});
