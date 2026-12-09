import test from "node:test";
import assert from "node:assert/strict";
import { classifyFunnel, previewFunnel, type CampaignLite, type FunnelRuleLite } from "./funnel";
import { autoTagPreview } from "./tags";
import { parseCmConfig } from "./config";

const c = (o: Partial<CampaignLite>): CampaignLite => ({ id: "1", name: "Diwali Sale", objective: "OUTCOME_SALES", category: "PERFORMANCE", tags: [], funnelStage: "UNSET", ...o });
const r = (o: Partial<FunnelRuleLite>): FunnelRuleLite => ({ id: "r", name: "r", priority: 100, isEnabled: true, match: {}, stage: "TOP", ...o });

test("lowest priority number wins", () => {
  const rules = [r({ id: "a", priority: 20, match: { nameContains: "sale" }, stage: "BOTTOM" }), r({ id: "b", priority: 10, match: { nameContains: "diwali" }, stage: "MID" })];
  assert.equal(classifyFunnel(rules, c({}))?.stage, "MID");
});
test("all conditions must match; empty rule never matches; disabled ignored", () => {
  assert.equal(classifyFunnel([r({ match: {} })], c({})), null);
  assert.equal(classifyFunnel([r({ match: { nameContains: "sale", objective: "REACH" } })], c({})), null);
  assert.equal(classifyFunnel([r({ isEnabled: false, match: { nameContains: "sale" } })], c({})), null);
  assert.equal(classifyFunnel([r({ match: { tag: "BRAND", category: "performance" } })], c({ tags: ["brand"] }))?.stage, "TOP");
});
test("preview skips manual overrides and counts", () => {
  const rules = [r({ match: { nameContains: "sale" }, stage: "BOTTOM" })];
  const p = previewFunnel(rules, [c({ id: "1" }), c({ id: "2" }), c({ id: "3", name: "x" }), c({ id: "4", funnelStage: "BOTTOM" })], new Set(["2"]));
  assert.equal(p.willChange, 1);
  assert.equal(p.skippedManual, 1);
  assert.equal(p.unmatched, 1);
  assert.equal(p.byStage.BOTTOM, 2);
});
test("auto tag preview excludes already tagged", () => {
  const out = autoTagPreview({ tagId: "t", nameContains: "SALE" }, [{ id: "1", name: "big sale", tagIds: [] }, { id: "2", name: "big sale", tagIds: ["t"] }]);
  assert.deepEqual(out.map((x) => x.id), ["1"]);
});
test("config parse tolerant", () => {
  assert.equal(parseCmConfig({ textRotation: "bogus" }).textRotation, "OFF");
  assert.equal(parseCmConfig(undefined).attributionWindow, "7d_click_1d_view");
});
