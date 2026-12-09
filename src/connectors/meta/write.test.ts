import { test } from "node:test";
import assert from "node:assert/strict";
import type { MetaCampaignSpec } from "@/lib/campaigns/types";
import { buildAdSetPayload, buildCampaignPayload, buildCreativePayload } from "./payloads";

const base: MetaCampaignSpec = {
  kind: "SALES_MANUAL",
  adAccountId: "a",
  budget: { type: "DAILY", amount: 1500.5, level: "CBO" },
  bidStrategy: "LOWEST_COST",
  audience: { countries: ["IN"], ageMin: 18, ageMax: 65, genders: "all", advantagePlusAudience: true },
  placements: "AUTOMATIC",
  creatives: [],
};

test("CBO campaign: minor units, paused, empty special categories", () => {
  const p = buildCampaignPayload({ name: "c", spec: base, startPaused: true });
  assert.equal(p.daily_budget, "150050");
  assert.equal(p.status, "PAUSED");
  assert.equal(p.objective, "OUTCOME_SALES");
  assert.equal(p.special_ad_categories, "[]");
  assert.equal(p.bid_strategy, "LOWEST_COST_WITHOUT_CAP");
});

test("ABO campaign has no budget, ad set carries it", () => {
  const spec = { ...base, budget: { ...base.budget, level: "ABO" as const } };
  const c = buildCampaignPayload({ name: "c", spec, startPaused: true });
  assert.equal(c.daily_budget, undefined);
  assert.equal(c.is_adset_budget_sharing_enabled, false);
  const a = buildAdSetPayload({ name: "a", campaignId: "1", spec, startPaused: true, pixelId: "px" });
  assert.equal(a.daily_budget, "150050");
  assert.deepEqual(JSON.parse(String(a.promoted_object)), { pixel_id: "px", custom_event_type: "PURCHASE" });
});

test("lifetime budget and live status", () => {
  const spec = { ...base, budget: { type: "LIFETIME" as const, amount: 10000, level: "CBO" as const }, endTime: "2026-12-31T00:00:00Z" };
  const p = buildCampaignPayload({ name: "c", spec, startPaused: false });
  assert.equal(p.lifetime_budget, "1000000");
  assert.equal(p.status, "ACTIVE");
});

test("ROAS floor x10000 on ad set; cost cap bid in minor units", () => {
  const roas = buildAdSetPayload({ name: "a", campaignId: "1", spec: { ...base, bidStrategy: "ROAS_FLOOR", targetRoas: 2.5 }, startPaused: true, pixelId: "px" });
  assert.deepEqual(JSON.parse(String(roas.bid_constraints)), { roas_average_floor: 25000 });
  assert.equal(roas.optimization_goal, "VALUE");
  const cap = buildAdSetPayload({ name: "a", campaignId: "1", spec: { ...base, bidStrategy: "COST_CAP", bidAmount: 300 }, startPaused: true, pixelId: "px" });
  assert.equal(cap.bid_amount, "30000");
});

test("targeting: India, regions, manual placements, catalog promoted object", () => {
  const spec: MetaCampaignSpec = {
    ...base,
    kind: "CATALOG_SALES",
    placements: { facebook: false, instagram: true },
    audience: { ...base.audience, genders: "female" },
  };
  const a = buildAdSetPayload({ name: "a", campaignId: "1", spec, startPaused: true, productSetExternalId: "ps1", regionKeys: ["1234"] });
  const t = JSON.parse(String(a.targeting));
  assert.deepEqual(t.geo_locations, { regions: [{ key: "1234" }] });
  assert.deepEqual(t.publisher_platforms, ["instagram"]);
  assert.deepEqual(t.genders, [2]);
  assert.equal(t.targeting_automation.advantage_audience, 1);
  assert.deepEqual(JSON.parse(String(a.promoted_object)), { product_set_id: "ps1" });
});

test("Advantage+ shopping: budget on campaign, no placement restrictions", () => {
  const spec: MetaCampaignSpec = { ...base, kind: "ADVANTAGE_PLUS_SHOPPING", budget: { ...base.budget, level: "ABO" }, placements: { facebook: true, instagram: false } };
  const t = JSON.parse(String(buildAdSetPayload({ name: "a", campaignId: "1", spec, startPaused: true, pixelId: "p" }).targeting));
  assert.equal(t.publisher_platforms, undefined);
  assert.equal(buildCampaignPayload({ name: "c", spec, startPaused: true }).daily_budget, "150050");
});

test("creative payload: link_data, video_data, url_tags, CTA fallback", () => {
  const creative = { assetId: "x", primaryText: "pt", headline: "h", cta: "WEIRD", landingUrl: "https://s.in/p" };
  const img = buildCreativePayload({ name: "n", pageId: "9", creative, imageHash: "abc", urlTags: "utm_source=facebook" });
  const o = JSON.parse(String(img.object_story_spec));
  assert.equal(o.link_data.image_hash, "abc");
  assert.equal(o.link_data.call_to_action.type, "SHOP_NOW");
  assert.equal(img.url_tags, "utm_source=facebook");
  const vid = JSON.parse(String(buildCreativePayload({ name: "n", pageId: "9", creative, videoId: "v", thumbnailUrl: "https://t" }).object_story_spec));
  assert.equal(vid.video_data.video_id, "v");
});
