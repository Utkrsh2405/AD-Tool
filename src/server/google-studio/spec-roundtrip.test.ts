import test from "node:test";
import assert from "node:assert/strict";
import { parseDraftSpec } from "@/lib/campaigns/spec";

test("advanced google specs survive publish-time re-parse", () => {
  const adv = { name: "x", marker: { a: [1, 2, 3] }, bidding: { strategy: "MAXIMIZE_CLICKS" } };
  const raw = {
    name: "Test", utm: { source: "google", medium: "cpc", campaign: "test", content: "a" }, startPaused: true,
    google: {
      kind: "SEARCH", adAccountId: "1234567890", budgetDaily: 500, bidding: "MAXIMIZE_CONVERSIONS", geoTargetIds: ["2356"], languageIds: ["1000"],
      search: { finalUrl: "https://shop.example.in", keywords: [{ text: "shoes", match: "BROAD" }], headlines: ["One", "Two", "Three"], descriptions: ["Desc one here", "Desc two here"] },
      searchAdvanced: adv, pmaxAdvanced: { p: 1 }, shoppingAdvanced: { s: 1 },
    },
  };
  const r = parseDraftSpec(raw);
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  assert.deepEqual(r.spec.google?.searchAdvanced, adv);
  assert.deepEqual(r.spec.google?.pmaxAdvanced, { p: 1 });
  assert.deepEqual(r.spec.google?.shoppingAdvanced, { s: 1 });
});
