import test from "node:test";
import assert from "node:assert/strict";
import { cleanBreakdownRows, type BreakdownInput } from "./ingest";

const base: BreakdownInput = { orgId: "o", platform: "META", accountRef: "a", entityType: "CAMPAIGN", entityId: "c", dimension: "REGION" as never, key: "k", label: "k", date: "2026-12-01", spend: 10, impressions: 100, clicks: 5, conversions: 1, revenue: 20 };

test("drops adset rows, NaN and clamps negatives", () => {
  const out = cleanBreakdownRows([base, { ...base, entityType: "ADSET" }, { ...base, impressions: NaN }, { ...base, spend: Infinity }, { ...base, clicks: -3 }]);
  assert.equal(out.length, 2);
  assert.equal(out[1].clicks, 0);
});
