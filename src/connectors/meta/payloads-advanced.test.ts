import { test } from "node:test";
import assert from "node:assert/strict";
import type { MetaCampaignSpec } from "@/lib/campaigns/types";
import { buildAdSetPayload, buildCampaignPayload, buildDynamicCreativePayload } from "./payloads";
import { validateMetaAdvanced, validateMetaSpec } from "@/lib/studio/validate-meta";

const base: MetaCampaignSpec = {
  kind: "SALES_MANUAL",
  adAccountId: "a",
  budget: { type: "DAILY", amount: 1000, level: "ABO" },
  bidStrategy: "LOWEST_COST",
  audience: { countries: ["IN"], ageMin: 18, ageMax: 65, genders: "all", advantagePlusAudience: false },
  placements: "AUTOMATIC",
  creatives: [],
};
const adset = (spec: MetaCampaignSpec) => buildAdSetPayload({ name: "a", campaignId: "1", spec, startPaused: true, pixelId: "px" });
const tgt = (spec: MetaCampaignSpec) => JSON.parse(adset(spec).targeting as string);

test("no advanced = unchanged output", () => {
  const p = adset(base);
  assert.equal(p.status, "PAUSED");
  assert.equal(p.attribution_spec, undefined);
  assert.equal(p.adset_schedule, undefined);
  assert.equal(buildCampaignPayload({ name: "c", spec: base, startPaused: true }).special_ad_categories, "[]");
});
test("cost cap, bid cap and ROAS floor scaling", () => {
  const cc = adset({ ...base, advanced: { bid: { strategy: "COST_CAP", capInr: 250.5 } } });
  assert.equal(cc.bid_strategy, "COST_CAP");
  assert.equal(cc.bid_amount, "25050");
  const bc = adset({ ...base, advanced: { bid: { strategy: "BID_CAP", capInr: 40 } } });
  assert.equal(bc.bid_strategy, "LOWEST_COST_WITH_BID_CAP");
  assert.equal(bc.bid_amount, "4000");
  const r = adset({ ...base, advanced: { bid: { strategy: "ROAS_FLOOR", roasFloor: 2.5 } } });
  assert.equal(r.bid_strategy, "LOWEST_COST_WITH_MIN_ROAS");
  assert.equal(r.optimization_goal, "VALUE");
  assert.equal(JSON.parse(r.bid_constraints as string).roas_average_floor, 25000);
});
test("CBO campaign carries advanced bid strategy", () => {
  const c = buildCampaignPayload({ name: "c", spec: { ...base, budget: { ...base.budget, level: "CBO" }, advanced: { bid: { strategy: "BID_CAP", capInr: 10 } } }, startPaused: true });
  assert.equal(c.bid_strategy, "LOWEST_COST_WITH_BID_CAP");
  assert.equal(c.status, "PAUSED");
});
test("targeting: placements, audiences, interests, regions, cities, languages", () => {
  const t = tgt({
    ...base,
    advanced: {
      placements: { facebook: ["feed", "story"], instagram: ["stream", "reels"], messenger: ["inbox"] },
      includeAudienceIds: ["11"], excludeAudienceIds: ["22"],
      interests: [{ id: "6003", name: "Yoga" }], regions: [{ key: "1234", name: "Karnataka" }], cities: [{ key: "9", name: "Pune", radiusKm: 10 }],
      languages: [{ id: 46, name: "Hindi" }], advantagePlusAudience: true,
    },
  });
  assert.deepEqual(t.publisher_platforms, ["facebook", "instagram", "messenger"]);
  assert.deepEqual(t.facebook_positions, ["feed", "story"]);
  assert.deepEqual(t.messenger_positions, ["messenger_home"]);
  assert.deepEqual(t.custom_audiences, [{ id: "11" }]);
  assert.deepEqual(t.excluded_custom_audiences, [{ id: "22" }]);
  assert.deepEqual(t.flexible_spec, [{ interests: [{ id: "6003", name: "Yoga" }] }]);
  assert.equal(t.geo_locations.countries, undefined);
  assert.deepEqual(t.geo_locations.cities, [{ key: "9", radius: 10, distance_unit: "kilometer" }]);
  assert.deepEqual(t.locales, [46]);
  assert.equal(t.targeting_automation.advantage_audience, 1);
});
test("dayparting only with lifetime budget; attribution; dynamic creative flag", () => {
  const sched = [{ days: [1, 2] as (0 | 1 | 2)[], startMinute: 540, endMinute: 1260 }];
  assert.equal(adset({ ...base, advanced: { schedule: sched } }).adset_schedule, undefined);
  const life = adset({ ...base, budget: { type: "LIFETIME", amount: 20000, level: "ABO" }, endTime: "2026-12-30T00:00:00+0530", advanced: { schedule: sched, attributionWindow: { click: 7, view: 1 }, dynamicCreative: true } });
  assert.equal(JSON.parse(life.adset_schedule as string)[0].start_minute, 540);
  assert.equal(life.pacing_type, '["day_parting"]');
  assert.equal(life.is_dynamic_creative, true);
  assert.deepEqual(JSON.parse(life.attribution_spec as string), [{ event_type: "CLICK_THROUGH", window_days: 7 }, { event_type: "VIEW_THROUGH", window_days: 1 }]);
});
test("special ad categories", () => {
  const c = buildCampaignPayload({ name: "c", spec: { ...base, advanced: { specialAdCategories: ["CREDIT", "NONE"] } }, startPaused: true });
  assert.equal(c.special_ad_categories, '["CREDIT"]');
  assert.equal(c.special_ad_category_country, '["IN"]');
});
test("dynamic creative asset_feed_spec", () => {
  const cr = { assetId: "x", primaryText: "T1", headline: "H1", cta: "SHOP_NOW", landingUrl: "https://a.in" };
  const p = buildDynamicCreativePayload({ name: "n", pageId: "pg", creatives: [cr, { ...cr, headline: "H2" }], imageHashes: ["h1", "h2", "h1"], urlTags: "utm_source=meta" });
  const f = JSON.parse(p.asset_feed_spec as string);
  assert.equal(f.images.length, 2);
  assert.equal(f.titles.length, 2);
  assert.equal(p.url_tags, "utm_source=meta");
});
test("validator: plain-English messages", () => {
  assert.ok(validateMetaAdvanced({ ...base, budget: { ...base.budget, amount: 10 }, advanced: {} }).some((m) => /below Meta's minimum/.test(m)));
  assert.ok(validateMetaAdvanced({ ...base, advanced: { schedule: [{ days: [1], startMinute: 0, endMinute: 600 }] } }).some((m) => /Dayparting needs a lifetime budget/.test(m)));
  assert.ok(validateMetaAdvanced({ ...base, advanced: { bid: { strategy: "COST_CAP" } } }).some((m) => /Cost cap needs an amount/.test(m)));
  assert.ok(validateMetaAdvanced({ ...base, advanced: { includeAudienceIds: ["1"], excludeAudienceIds: ["1"] } }).length > 0);
  const v = validateMetaSpec({ ...base, budget: { ...base.budget, amount: 100 }, advanced: { specialAdCategories: ["HOUSING"] } });
  assert.equal(v.errors.length, 0);
  assert.equal(v.warnings.length, 2);
  assert.deepEqual(validateMetaAdvanced({ ...base, advanced: {} }), []);
});
