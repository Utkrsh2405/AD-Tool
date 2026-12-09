import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRsaLimits, dedupeKeywords, detectMatchType, estimateAdStrength, formatKeyword, hashCustomerRow, normalizeEmail,
  normalizeKeywordText, normalizePhoneE164, partitionHashedRows, sha256Hex, suggestKeywordGroups, toMicros,
} from "./helpers";
import { buildAdvancedSearchOperations, bidModifier } from "./search-builder";
import type { SearchCampaignAdvancedSpec } from "@/lib/studio/google-contract";

test("keyword normalise, match type, format", () => {
  assert.equal(normalizeKeywordText("  [Running  SHOES!] "), "running shoes");
  assert.equal(detectMatchType("[a b]"), "EXACT");
  assert.equal(detectMatchType('"a b"'), "PHRASE");
  assert.equal(detectMatchType("a b", "BROAD"), "BROAD");
  assert.equal(formatKeyword("a b", "EXACT"), "[a b]");
  assert.equal(formatKeyword("a b", "PHRASE"), '"a b"');
});
test("dedupe keeps different match types, drops dupes and too long", () => {
  const r = dedupeKeywords([
    { text: "Shoes", matchType: "EXACT" }, { text: "shoes ", matchType: "EXACT" }, { text: "shoes", matchType: "PHRASE" },
    { text: "a b c d e f g h i j k", matchType: "BROAD" },
  ]);
  assert.equal(r.keywords.length, 2);
  assert.equal(r.dropped.length, 1);
});
test("rsa limits", () => {
  const ok = { headlines: ["One", "Two", "Three"], descriptions: ["Desc one", "Desc two"] };
  assert.deepEqual(checkRsaLimits(ok), []);
  assert.ok(checkRsaLimits({ ...ok, headlines: ["x".repeat(31), "b", "c"] }).some((m) => /limit is 30/.test(m)));
  assert.ok(checkRsaLimits({ ...ok, descriptions: ["x".repeat(91), "b"] }).some((m) => /limit is 90/.test(m)));
  assert.ok(checkRsaLimits({ ...ok, headlines: ["a", "A", "c"] }).some((m) => /identical/.test(m)));
  assert.ok(checkRsaLimits({ ...ok, path1: "x".repeat(16) }).length > 0);
});
test("group suggestion clusters by theme", () => {
  const mk = (t: string, n: number) => ({ text: t, avgMonthlySearches: n, competition: "LOW" as const });
  const g = suggestKeywordGroups([
    mk("running shoes men", 900), mk("running shoes women", 800), mk("running shoes kids", 100), mk("running shoes cheap", 50),
    mk("trail running shoes", 300), mk("running shoes for flat feet", 200), mk("shoes cheap", 40), mk("shoes cheap online", 30),
  ]);
  assert.ok(g.length >= 2);
  assert.ok(g.some((x) => x.theme === "cheap" && x.keywords.length >= 2));
});
test("ad strength heuristic", () => {
  const kws = [{ text: "running shoes", matchType: "PHRASE" as const }];
  const weak = estimateAdStrength({ headlines: ["a", "b", "c"], descriptions: ["d1", "d2"] }, kws);
  const strong = estimateAdStrength({
    headlines: ["Running Shoes Sale", "Buy Shoes Online", "Free Delivery India", "Cash On Delivery", "Top Rated Footwear", "Easy 30 Day Returns", "Lightweight Daily Trainers", "Shop Running Shoes Now"],
    descriptions: ["Comfortable running shoes made for Indian roads.", "Order today, delivered in 3 days.", "Trusted by 10,000 runners.", "Easy returns, secure payment."],
  }, kws);
  assert.equal(weak.strength, "POOR");
  assert.ok(["GOOD", "EXCELLENT"].includes(strong.strength));
});
test("customer match normalisation and hashing", () => {
  assert.equal(normalizeEmail(" Jane.Doe+Shop@GoogleMail.com "), "janedoe+shop@googlemail.com");
  assert.equal(normalizeEmail("A.B+c@example.com"), "a.b+c@example.com");
  assert.equal(normalizeEmail("nope"), null);
  assert.equal(normalizePhoneE164("98765 43210"), "+919876543210");
  assert.equal(normalizePhoneE164("+91-98765-43210"), "+919876543210");
  assert.equal(normalizePhoneE164("09876543210"), "+919876543210");
  assert.equal(normalizePhoneE164("919876543210"), "+919876543210");
  assert.equal(normalizePhoneE164("12345"), null);
  const row = hashCustomerRow({ email: "A@b.com", phone: "9876543210" });
  assert.equal(row?.hashedEmail, sha256Hex("a@b.com"));
  assert.equal(row?.hashedPhone, sha256Hex("+919876543210"));
  assert.match(row?.hashedEmail ?? "", /^[0-9a-f]{64}$/);
  assert.equal(hashCustomerRow({ email: "bad", phone: "1" }), null);
  assert.equal(partitionHashedRows([{ hashedEmail: "zz" }, { hashedEmail: sha256Hex("x") }]).invalid, 1);
});
test("micros", () => { assert.equal(toMicros(12.5), 12_500_000); assert.throws(() => toMicros(-1)); });

const spec: SearchCampaignAdvancedSpec = {
  name: "Shoes", budgetDailyInr: 1500, bidding: { strategy: "MAXIMIZE_CONVERSIONS", targetCpaInr: 300 }, finalUrl: "https://x.in",
  groups: [
    { name: "Men", keywords: [{ text: "running shoes men", matchType: "PHRASE" }], rsa: { headlines: ["A one", "B two", "C three"], descriptions: ["D one", "D two"], pins: { headlines: [{ text: "A one", position: 1 }] }, path1: "shoes" } },
    { name: "Women", maxCpcInr: 12, keywords: [{ text: "running shoes women", matchType: "EXACT", maxCpcInr: 15 }], rsa: { headlines: ["A", "B", "C"], descriptions: ["D one", "D two"] } },
  ],
  negatives: { campaign: [{ text: "free", matchType: "BROAD" }], sharedListIds: ["55"] },
  assets: {
    sitelinks: [{ text: "Men", finalUrl: "https://x.in/m" }, { text: "Women", finalUrl: "https://x.in/w" }], callouts: ["Free shipping"],
    structuredSnippets: [{ header: "Types", values: ["a", "b", "c"] }], call: { countryCode: "IN", phoneNumber: "+919876543210" },
    promotions: [{ promotionTarget: "Sale", discountPercent: 10, finalUrl: "https://x.in" }],
  },
  schedule: [{ day: "MONDAY", startHour: 9, endHour: 21, bidAdjustmentPct: 20 }],
  devices: { mobilePct: 30, desktopPct: -100 },
  locations: { includeIds: ["2356"], excludeIds: ["9999"], presence: "PRESENCE" }, languageIds: ["1000", "1023"],
  network: { searchNetwork: true, searchPartners: false, displayNetwork: false },
};
type Create = Record<string, unknown>;
test("advanced search ops: paused, micros, structure, temp names", () => {
  const r = buildAdvancedSearchOperations({ customerId: "123-456-7890", draftId: "d", name: "Shoes", spec, startPaused: true });
  const kinds = (k: string): Create[] => r.operations.filter((o) => k in o).map((o) => (o[k] as { create: Create }).create);
  assert.equal(kinds("campaignOperation")[0].status, "PAUSED");
  assert.equal(kinds("campaignOperation")[0].containsEuPoliticalAdvertising, "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING");
  assert.equal(kinds("campaignBudgetOperation")[0].amountMicros, "1500000000");
  assert.deepEqual(kinds("campaignOperation")[0].maximizeConversions, { targetCpaMicros: "300000000" });
  assert.equal(kinds("adGroupOperation").length, 2);
  assert.equal(kinds("adGroupOperation")[0].cpcBidMicros, undefined);
  assert.equal(kinds("adGroupOperation")[1].cpcBidMicros, "12000000");
  assert.equal(kinds("adGroupAdOperation").length, 2);
  const rsa = (kinds("adGroupAdOperation")[0].ad as { responsiveSearchAd: { headlines: { pinnedField?: string }[] } }).responsiveSearchAd;
  assert.equal(rsa.headlines[0].pinnedField, "HEADLINE_1");
  assert.equal(kinds("adGroupCriterionOperation").length, 2);
  const crit = kinds("campaignCriterionOperation");
  assert.ok(crit.some((c) => c.negative && c.location));
  assert.ok(crit.some((c) => c.device && c.bidModifier === 0));
  assert.ok(crit.some((c) => c.adSchedule && c.bidModifier === 1.2));
  assert.ok(crit.some((c) => c.negative && c.keyword));
  assert.equal(kinds("campaignSharedSetOperation").length, 1);
  assert.equal(kinds("assetOperation").length, 6);
  assert.equal(kinds("campaignAssetOperation").length, 6);
  assert.equal((kinds("assetOperation").find((a) => a.promotionAsset)!.promotionAsset as { percentOff: string }).percentOff, "10000000");
  // every temp name used is created earlier in the list
  const created = new Set<string>();
  for (const o of r.operations) {
    const c = Object.values(o)[0] as { create: Create };
    for (const [k, v] of Object.entries(c.create)) if (typeof v === "string" && /\/-\d+$/.test(v) && k !== "resourceName") assert.ok(created.has(v), `${k} -> ${v} used before created`);
    if (typeof c.create.resourceName === "string") created.add(c.create.resourceName);
  }
  assert.equal(bidModifier(-100), 0);
});
test("advanced search enabled only when not paused", () => {
  const r = buildAdvancedSearchOperations({ customerId: "1", draftId: "d", name: "S", spec, startPaused: false });
  assert.equal((r.operations[1] as { campaignOperation: { create: { status: string } } }).campaignOperation.create.status, "ENABLED");
});
