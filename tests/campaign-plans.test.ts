import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildGoogleBudgetOperation,
  buildGoogleCampaignOperation,
  buildMetaCampaignParams,
  planConfigurationSchema,
  taggedUrl,
  utmQuery,
} from "@/lib/campaign-plans/plan";
import { toMinorUnits } from "@/lib/money";

const config = planConfigurationSchema.parse({
  goal: "SALES", adAccountId: "acc", dailyBudget: 25.5, startDate: "2026-04-01",
  landingPageUrl: "https://shop.example.com/sale?ref=1", groupId: "group-123456",
});
const utm = { source: "google", medium: "cpc", campaign: "spring sale", content: "{adgroupid}" };

test("UTM tagging encodes values but keeps platform macros", () => {
  assert.equal(utmQuery(utm), "utm_source=google&utm_medium=cpc&utm_campaign=spring%20sale&utm_content={adgroupid}");
  assert.ok(taggedUrl(config.landingPageUrl, utm).startsWith("https://shop.example.com/sale?ref=1&utm_source="));
});

test("Meta campaigns are created paused with budgets in minor units", () => {
  const params = buildMetaCampaignParams("Spring", config, "USD");
  assert.equal(params.status, "PAUSED");
  assert.equal(params.objective, "OUTCOME_SALES");
  assert.equal(params.daily_budget, 2550);
  assert.equal(toMinorUnits(1000, "JPY"), 1000);
});

test("Google campaigns are paused, budgeted in micros and carry the UTM suffix", () => {
  assert.equal(buildGoogleBudgetOperation("Spring", config).create.amountMicros, "25500000");
  const operation = buildGoogleCampaignOperation("Spring", config, utm, "customers/1/campaignBudgets/2");
  assert.equal(operation.create.status, "PAUSED");
  assert.equal(operation.create.startDateTime, "2026-04-01 00:00:00");
  assert.deepEqual(operation.create.maximizeConversions, {});
  assert.equal(operation.create.finalUrlSuffix, utmQuery(utm));
});

test("plans reject end dates before start dates", () => {
  assert.equal(planConfigurationSchema.safeParse({ ...config, endDate: "2026-03-01" }).success, false);
});
