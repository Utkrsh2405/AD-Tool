import { test } from "node:test";
import assert from "node:assert/strict";
import { computeConfidence } from "./confidence";
import { normaliseValue, normaliseFreeText } from "./normalise";
import { BUILTIN_DIMENSIONS, OTHER, customKeyFromLabel, dimensionByKey, isImageDerivable, validateCustomDimension } from "./dimensions";
import { rankDimension, type AdPerf } from "./aggregate";
import { estimateTagging } from "./cost";
import { sampleTables } from "../../server/ai-hooks/sample";

const dim = (k: string) => dimensionByKey(k)!;

test("confidence is computed from ads and spend share only", () => {
  assert.equal(computeConfidence(8, 0.3).label, "Very sure");
  assert.equal(computeConfidence(8, 0.3).dots, 3);
  assert.equal(computeConfidence(3, 0.05).label, "Fairly sure");
  assert.equal(computeConfidence(1, 0.5).label, "Not sure yet", "one ad is never sure even with big spend share");
  assert.equal(computeConfidence(20, 0.01).label, "Not sure yet", "tiny spend share is never sure");
  assert.equal(computeConfidence(5, 0.1).level, "HIGH");
  assert.equal(computeConfidence(Number.NaN, Number.NaN).dots, 1);
});

test("catalogue: video/audio dimensions are flagged, image ones derivable", () => {
  const video = BUILTIN_DIMENSIONS.filter((d) => !isImageDerivable(d)).map((d) => d.key).sort();
  assert.deepEqual(video, ["editing_pace", "first_3_seconds", "music_tone", "spoken_language"]);
  assert.equal(BUILTIN_DIMENSIONS.length, 14);
  for (const k of ["theme", "text_language", "offer_type", "social_proof", "cta", "concept", "setting", "production_style", "presenter_gender"]) {
    assert.ok(isImageDerivable(dim(k)), k);
  }
});

test("normalise maps to the controlled vocabulary or Other", () => {
  assert.equal(normaliseValue(dim("offer_type"), "percent off"), "Percent off");
  assert.equal(normaliseValue(dim("offer_type"), "Discount"), "Percent off");
  assert.equal(normaliseValue(dim("offer_type"), "BOGO"), "Buy one get one");
  assert.equal(normaliseValue(dim("presenter_gender"), "female"), "Woman");
  assert.equal(normaliseValue(dim("theme"), "diwali"), "Diwali");
  assert.equal(normaliseValue(dim("theme"), "something totally new"), OTHER);
  assert.equal(normaliseValue(dim("theme"), ""), OTHER);
  assert.equal(normaliseValue(dim("theme"), 42), OTHER);
  assert.equal(normaliseValue(dim("cta"), "unknown"), OTHER);
});

test("custom dimension values are tidied, not forced into a list", () => {
  const c = { key: "custom_pet", label: "Pet", help: "", source: "IMAGE_COPY" as const, vocab: [], isCustom: true };
  assert.equal(normaliseValue(c, "  DOG. "), "Dog");
  assert.equal(normaliseFreeText("other"), OTHER);
  assert.equal(customKeyFromLabel("Pet in picture!"), "custom_pet_in_picture");
  assert.ok(validateCustomDimension("x", "something long enough"));
  assert.equal(validateCustomDimension("Pet", "Which pet is shown"), null);
});

test("rankDimension ranks by ROAS, Other last, counts distinct ads, spend share sums to 1", () => {
  const ads: AdPerf[] = [
    { adId: "a1", creativeId: "c1", platform: "META", spend: 1000, revenue: 4000 },
    { adId: "a2", creativeId: "c2", platform: "META", spend: 1000, revenue: 2000 },
    { adId: "a3", creativeId: "c3", platform: "GOOGLE", spend: 2000, revenue: 2000 },
    { adId: "a4", creativeId: "c4", platform: "GOOGLE", spend: 500, revenue: 5000 },
    { adId: "a5", creativeId: "cX", platform: "META", spend: 999, revenue: 1 },
  ];
  const tags = new Map([["c1", "Diwali"], ["c2", "Diwali"], ["c3", "Summer"], ["c4", OTHER]]);
  const t = rankDimension("theme", "Theme", ads, tags);
  assert.deepEqual(t.rows.map((r) => r.value), ["Diwali", "Summer", OTHER], "Other last even with the best ROAS");
  assert.equal(t.rows[0].adsCount, 2);
  assert.equal(t.rows[0].roas, 3);
  assert.equal(t.taggedAds, 4, "untagged ad c X excluded");
  assert.ok(Math.abs(t.rows.reduce((n, r) => n + r.spendShare, 0) - 1) < 1e-9);
});

test("tagging cost estimate grows with creatives and is zero for none", () => {
  const a = estimateTagging({ model: "claude-sonnet-5-5", creatives: 100, dimensions: 9 });
  const b = estimateTagging({ model: "claude-sonnet-5-5", creatives: 200, dimensions: 9 });
  assert.ok(a.costInr > 0 && b.costInr > a.costInr);
  assert.equal(estimateTagging({ model: "claude-sonnet-5-5", creatives: 0, dimensions: 9 }).costInr, 0);
  const noImg = estimateTagging({ model: "claude-sonnet-5-5", creatives: 100, dimensions: 9, withImageShare: 0 });
  assert.ok(noImg.costInr < a.costInr);
});

test("sample tables are deterministic and have mixed confidence", () => {
  const dims = BUILTIN_DIMENSIONS;
  const a = sampleTables(dims);
  const b = sampleTables(dims);
  assert.deepEqual(a.tables, b.tables);
  assert.equal(a.tables.length, 14);
  const levels = new Set(a.tables.flatMap((t) => t.rows.map((r) => r.confidence.level)));
  assert.ok(levels.size >= 2, "mixed confidence levels");
  const meta = sampleTables(dims, "META");
  assert.ok(meta.adCount < a.adCount);
});
