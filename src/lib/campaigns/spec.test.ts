import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDraftSpec, maxDailyBudgetInr } from "./spec";
import { validSpec } from "./fixtures";
import { CAMPAIGN_TEMPLATES } from "./templates";

function errs(input: unknown): string[] {
  const r = parseDraftSpec(input);
  return r.ok ? [] : r.errors.map((e) => e.path);
}
function mutate(fn: (s: ReturnType<typeof validSpec>) => void): unknown {
  const s = validSpec();
  fn(s);
  return s;
}

test("valid spec passes", () => {
  assert.equal(parseDraftSpec(validSpec()).ok, true);
});

test("non-object and empty platforms fail", () => {
  assert.ok(errs(null).length > 0);
  assert.ok(errs(mutate((s) => { delete s.meta; delete s.google; })).includes("meta"));
});

test("name required and bounded", () => {
  assert.ok(errs(mutate((s) => { s.name = "  "; })).includes("name"));
  assert.ok(errs(mutate((s) => { s.name = "x".repeat(101); })).includes("name"));
});

test("meta daily budget bounds", () => {
  assert.ok(errs(mutate((s) => { s.meta!.budget.amount = 10; })).includes("meta.budget.amount"));
  assert.ok(errs(mutate((s) => { s.meta!.budget.amount = maxDailyBudgetInr() + 1; })).includes("meta.budget.amount"));
  assert.ok(errs(mutate((s) => { s.meta!.budget.amount = -5; })).includes("meta.budget.amount"));
  assert.ok(errs(mutate((s) => { s.meta!.budget.amount = NaN; })).length > 0);
  assert.equal(parseDraftSpec(mutate((s) => { s.meta!.budget.amount = maxDailyBudgetInr(); })).ok, true);
});

test("meta lifetime budget requires endTime", () => {
  const bad = mutate((s) => { s.meta!.budget = { type: "LIFETIME", amount: 20000, level: "CBO" }; });
  assert.ok(errs(bad).includes("meta.endTime"));
  const good = mutate((s) => {
    s.meta!.budget = { type: "LIFETIME", amount: 20000, level: "CBO" };
    s.meta!.startTime = "2026-11-01T00:00:00Z";
    s.meta!.endTime = "2026-11-11T00:00:00Z";
  });
  assert.equal(parseDraftSpec(good).ok, true);
});

test("meta lifetime per-day bounds and end after start", () => {
  const tiny = mutate((s) => {
    s.meta!.budget = { type: "LIFETIME", amount: 100, level: "CBO" };
    s.meta!.startTime = "2026-11-01T00:00:00Z";
    s.meta!.endTime = "2026-11-11T00:00:00Z";
  });
  assert.ok(errs(tiny).includes("meta.budget.amount"));
  const reversed = mutate((s) => {
    s.meta!.startTime = "2026-11-11T00:00:00Z";
    s.meta!.endTime = "2026-11-01T00:00:00Z";
  });
  assert.ok(errs(reversed).includes("meta.endTime"));
});

test("meta bid strategy needs its amount", () => {
  assert.ok(errs(mutate((s) => { s.meta!.bidStrategy = "COST_CAP"; })).includes("meta.bidAmount"));
  assert.ok(errs(mutate((s) => { s.meta!.bidStrategy = "ROAS_FLOOR"; })).includes("meta.targetRoas"));
  assert.equal(parseDraftSpec(mutate((s) => { s.meta!.bidStrategy = "COST_CAP"; s.meta!.bidAmount = 200; })).ok, true);
});

test("catalog sales needs product set", () => {
  assert.ok(errs(mutate((s) => { s.meta!.kind = "CATALOG_SALES"; })).includes("meta.productSetId"));
});

test("meta creatives: required, CTA enum, url, limits", () => {
  assert.ok(errs(mutate((s) => { s.meta!.creatives = []; })).includes("meta.creatives"));
  assert.ok(errs(mutate((s) => { s.meta!.creatives[0]!.cta = "CLICK_ME"; })).includes("meta.creatives.0.cta"));
  assert.ok(errs(mutate((s) => { s.meta!.creatives[0]!.landingUrl = "javascript:alert(1)"; })).includes("meta.creatives.0.landingUrl"));
  assert.ok(errs(mutate((s) => { s.meta!.creatives[0]!.landingUrl = "shop.in"; })).includes("meta.creatives.0.landingUrl"));
  assert.ok(errs(mutate((s) => { s.meta!.creatives[0]!.headline = "h".repeat(256); })).includes("meta.creatives.0.headline"));
});

test("audience age order", () => {
  assert.ok(errs(mutate((s) => { s.meta!.audience.ageMin = 40; s.meta!.audience.ageMax = 30; })).includes("meta.audience.ageMax"));
  assert.ok(errs(mutate((s) => { s.meta!.audience.ageMin = 13; })).length > 0);
});

test("google budget bounds", () => {
  assert.ok(errs(mutate((s) => { s.google!.budgetDaily = 1; })).includes("google.budgetDaily"));
  assert.ok(errs(mutate((s) => { s.google!.budgetDaily = maxDailyBudgetInr() + 1; })).includes("google.budgetDaily"));
});

test("pmax headline limit 30", () => {
  assert.ok(errs(mutate((s) => { s.google!.pmax!.headlines[0] = "x".repeat(31); })).includes("google.pmax.headlines.0"));
  assert.equal(parseDraftSpec(mutate((s) => { s.google!.pmax!.headlines[0] = "x".repeat(30); })).ok, true);
});

test("pmax counts: headlines 3-15, long 1-5, descriptions 2-5", () => {
  assert.ok(errs(mutate((s) => { s.google!.pmax!.headlines = ["a", "b"]; })).includes("google.pmax.headlines"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.headlines = Array.from({ length: 16 }, (_, i) => `h${i}`); })).includes("google.pmax.headlines"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.longHeadlines = []; })).includes("google.pmax.longHeadlines"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.longHeadlines[0] = "y".repeat(91); })).includes("google.pmax.longHeadlines.0"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.descriptions = ["one"]; })).includes("google.pmax.descriptions"));
});

test("pmax first description <= 60 and business name <= 25", () => {
  assert.ok(errs(mutate((s) => { s.google!.pmax!.descriptions[0] = "d".repeat(61); })).includes("google.pmax.descriptions.0"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.businessName = "b".repeat(26); })).includes("google.pmax.businessName"));
  assert.ok(errs(mutate((s) => { s.google!.pmax!.imageAssetIds = []; })).includes("google.pmax.imageAssetIds"));
});

test("kind requires its block / merchant", () => {
  assert.ok(errs(mutate((s) => { delete s.google!.pmax; })).includes("google.pmax"));
  assert.ok(errs(mutate((s) => { s.google!.kind = "SEARCH"; })).includes("google.search"));
  assert.ok(errs(mutate((s) => { s.google!.kind = "SHOPPING"; })).includes("google.merchantCenterId"));
});

test("google target ROAS / CPA required for those strategies", () => {
  assert.ok(errs(mutate((s) => { s.google!.bidding = "TARGET_ROAS"; })).includes("google.targetRoas"));
  assert.ok(errs(mutate((s) => { s.google!.bidding = "TARGET_CPA"; })).includes("google.targetCpa"));
  assert.equal(parseDraftSpec(mutate((s) => { s.google!.bidding = "TARGET_ROAS"; s.google!.targetRoas = 3; })).ok, true);
});

test("search ad limits", () => {
  const search = (over: object) =>
    mutate((s) => {
      s.google!.kind = "SEARCH";
      s.google!.search = {
        finalUrl: "https://shop.in",
        keywords: [{ text: "ranger shoes", match: "EXACT" }],
        headlines: ["One", "Two", "Three"],
        descriptions: ["Desc one here", "Desc two here"],
        ...over,
      };
    });
  assert.equal(parseDraftSpec(search({})).ok, true);
  assert.ok(errs(search({ headlines: ["a".repeat(31), "b", "c"] })).includes("google.search.headlines.0"));
  assert.ok(errs(search({ descriptions: ["a", "b", "c", "d", "e"] })).includes("google.search.descriptions"));
  assert.ok(errs(search({ keywords: [] })).includes("google.search.keywords"));
});

test("google dates must be ordered", () => {
  assert.ok(errs(mutate((s) => { s.google!.startDate = "2026-11-10"; s.google!.endDate = "2026-11-01"; })).includes("google.endDate"));
  assert.ok(errs(mutate((s) => { s.google!.startDate = "10/11/2026"; })).includes("google.startDate"));
});

test("locations required", () => {
  assert.ok(errs(mutate((s) => { s.google!.geoTargetIds = []; })).includes("google.geoTargetIds"));
});

test("templates are well-formed", () => {
  assert.ok(CAMPAIGN_TEMPLATES.length >= 4);
  for (const t of CAMPAIGN_TEMPLATES) {
    assert.ok(t.key && t.name && t.description);
    assert.equal(t.spec.startPaused, true);
  }
});
