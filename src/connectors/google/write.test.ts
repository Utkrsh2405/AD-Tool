import test from "node:test";
import assert from "node:assert/strict";
import type { GoogleCampaignSpec } from "@/lib/campaigns/types";
import {
  buildPmaxMutateOperations, buildSearchMutateOperations, buildShoppingMutateOperations,
  imageFieldType, biddingFields, type BuildArgs, type MutateOp,
} from "./write-builders";

const base: GoogleCampaignSpec = {
  kind: "PMAX", adAccountId: "a", budgetDaily: 1500.5, bidding: "TARGET_ROAS", targetRoas: 4,
  geoTargetIds: ["2356"], languageIds: ["1000", "1023"], merchantCenterId: "123456",
  pmax: { assetGroupName: "AG", businessName: "Shop", finalUrl: "https://x.in", headlines: ["a", "b", "c"], longHeadlines: ["long one"], descriptions: ["d1", "d2"], imageAssetIds: [] },
  search: { finalUrl: "https://x.in", keywords: [{ text: "shoes", match: "EXACT" }], negativeKeywords: ["free"], headlines: ["h1", "h2", "h3"], descriptions: ["d1", "d2"] },
};
const args = (over: Partial<GoogleCampaignSpec> = {}, paused = true): BuildArgs => ({
  customerId: "123-456-7890", draftId: "d1", name: "Camp", spec: { ...base, ...over }, startPaused: paused, finalUrlSuffix: "utm_source=google",
  images: [
    { id: "i1", name: "land", dataBase64: "AAA", width: 1200, height: 628 },
    { id: "i2", name: "sq", dataBase64: "BBB", width: 1000, height: 1000 },
  ],
});
const find = (ops: MutateOp[], key: string) => ops.filter((o) => key in o).map((o) => (o[key] as { create: Record<string, unknown> }).create);

test("pmax budget in micros, not shared, paused", () => {
  const r = buildPmaxMutateOperations(args());
  const [b] = find(r.operations, "campaignBudgetOperation");
  assert.equal(b.amountMicros, "1500500000");
  assert.equal(b.explicitlyShared, false);
  const [c] = find(r.operations, "campaignOperation");
  assert.equal(c.status, "PAUSED");
  assert.equal(c.advertisingChannelType, "PERFORMANCE_MAX");
  assert.deepEqual(c.maximizeConversionValue, { targetRoas: 4 });
  assert.equal(c.urlExpansionOptOut, true);
  assert.equal(c.finalUrlSuffix, "utm_source=google");
});
test("pmax enabled when not paused", () => {
  const r = buildPmaxMutateOperations(args({}, false));
  assert.equal(find(r.operations, "campaignOperation")[0].status, "ENABLED");
  assert.equal(find(r.operations, "assetGroupOperation")[0].status, "ENABLED");
});
test("pmax temp ids consistent", () => {
  const r = buildPmaxMutateOperations(args());
  const [c] = find(r.operations, "campaignOperation");
  assert.equal(c.resourceName, r.resourceNames.campaign);
  assert.equal(c.campaignBudget, r.resourceNames.budget);
  const [ag] = find(r.operations, "assetGroupOperation");
  assert.equal(ag.campaign, r.resourceNames.campaign);
  const links = find(r.operations, "assetGroupAssetOperation");
  assert.ok(links.every((l) => l.assetGroup === ag.resourceName));
  const created = new Set(find(r.operations, "assetOperation").map((a) => a.resourceName));
  assert.ok(links.every((l) => created.has(l.asset)));
  assert.equal(new Set(created).size, created.size);
});
test("pmax asset field types", () => {
  const types = find(buildPmaxMutateOperations(args()).operations, "assetGroupAssetOperation").map((l) => l.fieldType);
  for (const t of ["HEADLINE", "LONG_HEADLINE", "DESCRIPTION", "BUSINESS_NAME", "MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE"]) assert.ok(types.includes(t), t);
});
test("pmax custom label listing tree", () => {
  const r = buildPmaxMutateOperations(args({ customLabel: { slot: "custom_label_1", value: "BEST" } }));
  const f = find(r.operations, "assetGroupListingGroupFilterOperation");
  assert.deepEqual(f.map((x) => x.type), ["SUBDIVISION", "UNIT_INCLUDED", "UNIT_EXCLUDED"]);
  assert.deepEqual((f[1].caseValue as Record<string, unknown>).productCustomAttribute, { index: "INDEX1", value: "BEST" });
  assert.equal(f[1].parentListingGroupFilter, f[0].resourceName);
});
test("pmax without merchant is not retail", () => {
  const r = buildPmaxMutateOperations(args({ merchantCenterId: undefined }));
  assert.equal(find(r.operations, "assetGroupListingGroupFilterOperation").length, 0);
  assert.equal(find(r.operations, "campaignOperation")[0].shoppingSetting, undefined);
});
test("pmax rejects odd image ratio", () => {
  const a = args();
  a.images = [{ id: "x", name: "x", dataBase64: "A", width: 300, height: 100 }];
  assert.throws(() => buildPmaxMutateOperations(a));
});
test("image ratios", () => {
  assert.equal(imageFieldType(1200, 628), "MARKETING_IMAGE");
  assert.equal(imageFieldType(800, 1000), "PORTRAIT_MARKETING_IMAGE");
  assert.equal(imageFieldType(1, 1), "SQUARE_MARKETING_IMAGE");
});
test("search ops", () => {
  const r = buildSearchMutateOperations(args({ kind: "SEARCH", bidding: "MAXIMIZE_CONVERSIONS" }));
  const [c] = find(r.operations, "campaignOperation");
  assert.equal(c.status, "PAUSED");
  assert.equal((c.networkSettings as Record<string, boolean>).targetSearchNetwork, false);
  assert.equal(find(r.operations, "campaignCriterionOperation").filter((x) => x.negative).length, 1);
  const crit = find(r.operations, "adGroupCriterionOperation");
  assert.deepEqual(crit[0].keyword, { text: "shoes", matchType: "EXACT" });
  const [ad] = find(r.operations, "adGroupAdOperation");
  assert.equal(ad.status, "PAUSED");
  assert.equal((find(r.operations, "adGroupOperation")[0] as { campaign: string }).campaign, r.resourceNames.campaign);
});
test("search manual cpc sets ad group bid micros", () => {
  const r = buildSearchMutateOperations(args({ kind: "SEARCH", bidding: "MANUAL_CPC", budgetDaily: 1000 }));
  assert.equal(find(r.operations, "adGroupOperation")[0].cpcBidMicros, "50000000");
});
test("targeting India + languages", () => {
  const ops = find(buildSearchMutateOperations(args({ kind: "SEARCH" })).operations, "campaignCriterionOperation");
  assert.ok(ops.some((o) => JSON.stringify(o.location).includes("geoTargetConstants/2356")));
  assert.equal(ops.filter((o) => o.language).length, 2);
});
test("shopping ops with priority and label", () => {
  const r = buildShoppingMutateOperations(args({ kind: "SHOPPING", bidding: "MANUAL_CPC", shoppingPriority: 2, customLabel: { slot: "custom_label_0", value: "SALE" } }));
  const [c] = find(r.operations, "campaignOperation");
  assert.equal(c.advertisingChannelType, "SHOPPING");
  assert.equal((c.shoppingSetting as Record<string, unknown>).campaignPriority, 2);
  assert.equal((c.shoppingSetting as Record<string, unknown>).merchantId, "123456");
  assert.equal(find(r.operations, "adGroupOperation")[0].type, "SHOPPING_PRODUCT_ADS");
  const crits = find(r.operations, "adGroupCriterionOperation");
  assert.equal(crits.length, 3);
  assert.equal(crits[2].negative, true);
});
test("shopping requires merchant center", () => {
  assert.throws(() => buildShoppingMutateOperations(args({ kind: "SHOPPING", merchantCenterId: undefined })));
});
test("bidding mapping", () => {
  assert.deepEqual(biddingFields({ ...base, bidding: "TARGET_CPA", kind: "SEARCH", targetCpa: 250 }), { targetCpa: { targetCpaMicros: "250000000" } });
  assert.throws(() => biddingFields({ ...base, bidding: "TARGET_ROAS", targetRoas: undefined }));
  assert.throws(() => biddingFields({ ...base, bidding: "MANUAL_CPC" }));
});
