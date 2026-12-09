import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogRule, engagementRule, lookalikeSpec, ratioFromPct, reachTier, websiteRule, lookalikeName } from "./rules";

test("website rule with exclusion and retention clamp", () => {
  const r = websiteRule({ name: "n", pixelId: "p1", rule: { type: "EVENT", eventName: "AddToCart" }, excludeEvent: { eventName: "Purchase" }, retentionDays: 999 }) as any;
  assert.equal(r.inclusions.rules[0].retention_seconds, 180 * 86400);
  assert.equal(r.inclusions.rules[0].event_sources[0].type, "pixel");
  assert.equal(r.exclusions.rules[0].filter.filters[0].value, "Purchase");
});
test("lead form opened not submitted", () => {
  const r = engagementRule({ name: "n", retentionDays: 30, source: { type: "LEAD_FORM", formIds: ["1"], event: "OPENED_NOT_SUBMITTED" } }) as any;
  assert.ok(r.exclusions);
});
test("catalog rule", () => {
  const r = catalogRule({ name: "n", catalogId: "c", event: "VIEWED_NOT_PURCHASED", retentionDays: 14 }) as any;
  assert.equal(r.inclusions.rules[0].filter.filters[0].value, "ViewContent");
});
test("lookalike spec by api version and ratio", () => {
  assert.deepEqual(lookalikeSpec(0.01, "IN", "v25.0"), { type: "similarity", ratio: 0.01, country: "IN" });
  assert.deepEqual(lookalikeSpec(0.02, "IN", "v27.0"), { type: "similarity", ratio: 0.02 });
  assert.equal(ratioFromPct(3), 0.03);
  assert.equal(lookalikeName(undefined, "Buyers", 2), "Buyers - Lookalike 2%");
});
test("reach tiers", () => {
  assert.equal(reachTier(1000, 5000), "TOO_NARROW");
  assert.equal(reachTier(1e6, 2e6), "IDEAL");
  assert.equal(reachTier(2e8, 3e8), "BROAD");
});
