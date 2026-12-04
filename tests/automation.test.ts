import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMetrics, evaluateCampaignRule, ruleDefinitionSchema, type DailyPerformance } from "@/lib/automation/rules";

const end = new Date("2026-03-10T00:00:00Z");
const day = (date: string, spend: number, conversionValue: number, conversions = 1): DailyPerformance =>
  ({ date, spend, impressions: 1000, clicks: 50, conversions, conversionValue });

test("computeMetrics returns null ratios without denominators", () => {
  const metrics = computeMetrics([{ date: "2026-03-09", spend: 10, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 }]);
  assert.equal(metrics.roas, 0);
  assert.equal(metrics.cpa, null);
  assert.equal(metrics.ctr, null);
});

test("rule matches on the aggregated lookback window only", () => {
  const rows = [day("2026-03-07", 100, 50), day("2026-03-08", 100, 50), day("2026-03-09", 100, 50), day("2026-03-01", 1000, 10_000)];
  const result = evaluateCampaignRule(rows, { conditions: [{ metric: "roas", operator: "lt", value: 1 }], lookbackDays: 3, consecutiveDays: 1 }, end);
  assert.equal(result.matched, true);
  assert.equal(result.metrics.spend, 300);
});

test("consecutive days require every recent day to match", () => {
  const rows = [day("2026-03-08", 100, 50), day("2026-03-09", 100, 500)];
  const definition = { conditions: [{ metric: "roas" as const, operator: "lt" as const, value: 3 }], lookbackDays: 2, consecutiveDays: 2 };
  assert.equal(evaluateCampaignRule(rows, { ...definition, consecutiveDays: 1 }, end).matched, true);
  assert.equal(evaluateCampaignRule(rows, definition, end).matched, false);
});

test("days without synced data prevent a match", () => {
  const rows = [day("2026-03-07", 0, 0, 0), day("2026-03-09", 0, 0, 0)];
  const definition = { conditions: [{ metric: "clicks" as const, operator: "lt" as const, value: 500 }], lookbackDays: 3, consecutiveDays: 1 };
  assert.equal(evaluateCampaignRule(rows, definition, end).matched, false);
  assert.equal(evaluateCampaignRule([...rows, day("2026-03-08", 0, 0, 0)], definition, end).matched, true);
});

test("a CPA condition never matches a campaign with zero conversions", () => {
  const rows = [day("2026-03-09", 100, 0, 0)];
  assert.equal(evaluateCampaignRule(rows, { conditions: [{ metric: "cpa", operator: "gt", value: 10 }], lookbackDays: 1, consecutiveDays: 1 }, end).matched, false);
});

test("rule definitions default to dry run and reject impossible windows", () => {
  const base = { scope: {}, conditions: [{ metric: "spend", operator: "gt", value: 10 }], lookbackDays: 3 };
  assert.equal(ruleDefinitionSchema.parse(base).dryRun, true);
  assert.equal(ruleDefinitionSchema.safeParse({ ...base, consecutiveDays: 5 }).success, false);
});

test("accountDayStart uses the ad account's local date", async () => {
  const { accountDayStart } = await import("@/lib/automation/run");
  const now = new Date("2026-03-10T03:00:00Z");
  assert.equal(accountDayStart(now, "America/Los_Angeles").toISOString().slice(0, 10), "2026-03-09");
  assert.equal(accountDayStart(now, "Asia/Kolkata").toISOString().slice(0, 10), "2026-03-10");
  assert.equal(accountDayStart(now, null).toISOString().slice(0, 10), "2026-03-09");
});
