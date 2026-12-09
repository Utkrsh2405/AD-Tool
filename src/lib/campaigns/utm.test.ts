import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_UTM, appendUtm, metaUrlTags, resolveUtm, slugToken } from "./utm";

const ctx = { platform: "meta" as const, campaignName: "Diwali Sale 2026!", adName: "Hero Video V2", date: "2026-10-20" };

test("slugToken normalises", () => {
  assert.equal(slugToken("Diwali Sale 2026!"), "diwali_sale_2026");
  assert.equal(slugToken("  Cafe  Offer "), "cafe_offer");
  assert.equal(slugToken("a--b__c"), "a--b_c");
  assert.equal(slugToken("!!!"), "");
});

test("resolveUtm with default template", () => {
  assert.deepEqual(resolveUtm(DEFAULT_UTM, ctx), {
    source: "meta",
    medium: "paid",
    campaign: "diwali_sale_2026",
    content: "hero_video_v2",
  });
});

test("resolveUtm tokens: platform, date, adset, term", () => {
  const r = resolveUtm(
    { source: "{platform}", medium: "cpc", campaign: "{campaign_name}_{date}", content: "{adset_name}", term: "{ad_name}" },
    { ...ctx, platform: "google", adsetName: "Lookalike 1%" },
  );
  assert.equal(r.source, "google");
  assert.equal(r.campaign, "diwali_sale_2026_2026-10-20");
  assert.equal(r.content, "lookalike_1");
  assert.equal(r.term, "hero_video_v2");
});

test("unknown tokens are dropped and empty term omitted", () => {
  const r = resolveUtm({ source: "x{foo}", medium: "paid", campaign: "c", content: "{ad_name}", term: "" }, { platform: "meta", campaignName: "c" });
  assert.equal(r.source, "x");
  assert.equal(r.content, "");
  assert.equal("term" in r, false);
});

test("appendUtm adds params to plain URL", () => {
  const u = resolveUtm(DEFAULT_UTM, ctx);
  assert.equal(
    appendUtm("https://shop.in/p/1", u),
    "https://shop.in/p/1?utm_source=meta&utm_medium=paid&utm_campaign=diwali_sale_2026&utm_content=hero_video_v2",
  );
});

test("appendUtm preserves existing query and hash", () => {
  const u = resolveUtm(DEFAULT_UTM, ctx);
  const out = appendUtm("https://shop.in/p/1?variant=42&q=a%20b#reviews", u);
  assert.ok(out.startsWith("https://shop.in/p/1?variant=42&q=a%20b&utm_source=meta"));
  assert.ok(out.endsWith("#reviews"));
});

test("appendUtm is idempotent", () => {
  const u = resolveUtm(DEFAULT_UTM, ctx);
  const once = appendUtm("https://shop.in/?a=1", u);
  assert.equal(appendUtm(once, u), once);
  assert.equal((once.match(/utm_source/g) ?? []).length, 1);
});

test("appendUtm never overrides user utm params", () => {
  const u = resolveUtm(DEFAULT_UTM, ctx);
  const out = appendUtm("https://shop.in/?utm_source=newsletter", u);
  assert.ok(out.includes("utm_source=newsletter"));
  assert.ok(!out.includes("utm_source=meta"));
  assert.ok(out.includes("utm_medium=paid"));
});

test("appendUtm URL-encodes values and handles trailing ? or &", () => {
  const u = { source: "a b", medium: "m&n", campaign: "c", content: "" };
  assert.equal(appendUtm("https://shop.in/?", u), "https://shop.in/?utm_source=a%20b&utm_medium=m%26n&utm_campaign=c");
  assert.equal(
    appendUtm("https://shop.in/?x=1&", u),
    "https://shop.in/?x=1&utm_source=a%20b&utm_medium=m%26n&utm_campaign=c",
  );
});

test("appendUtm leaves non-http / invalid URLs alone", () => {
  const u = resolveUtm(DEFAULT_UTM, ctx);
  assert.equal(appendUtm("not a url", u), "not a url");
  assert.equal(appendUtm("javascript:alert(1)", u), "javascript:alert(1)");
});

test("metaUrlTags uses Meta dynamic tokens and facebook source", () => {
  const t = metaUrlTags({ ...DEFAULT_UTM, campaign: "{campaign_name}_{date}", content: "{ad_name}" }, { date: "2026-10-20" });
  assert.equal(
    t,
    "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}_2026-10-20&utm_content={{ad.name}}",
  );
});

test("metaUrlTags slugifies static text and supports adset + term", () => {
  const t = metaUrlTags({ source: "Meta Ads", medium: "Paid Social", campaign: "{campaign_name}", content: "{adset_name}", term: "x y" });
  assert.equal(
    t,
    "utm_source=meta_ads&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{adset.name}}&utm_term=x_y",
  );
});
