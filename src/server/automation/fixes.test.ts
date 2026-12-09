import test from "node:test";
import assert from "node:assert/strict";
import { formToRuleData, ruleToForm } from "./budget-rule";
import { BUDGET_PRESETS } from "./model";
import { parseCmConfig } from "../../lib/campaign-manager/config";

test("budget floor is stored where the engine reads it and round-trips", () => {
  const form = { ...BUDGET_PRESETS[0].form, minBudget: 500 };
  const d = formToRuleData(form);
  assert.equal((d.scope as Record<string, unknown>).minBudget, 500);
  assert.equal(ruleToForm({ ...d, platform: d.platform, actionValue: d.actionValue, maxBudgetCap: d.maxBudgetCap }).minBudget, 500);
  assert.equal(ruleToForm({ ...d, scope: { minBudgetFloor: 300 }, platform: null }).minBudget, 300);
});

test("parseCmConfig keeps valid keys when one key is invalid", () => {
  const c = parseCmConfig({ logoUrl: "http://bad", excludedSalesChannels: ["pos"] });
  assert.deepEqual(c.excludedSalesChannels, ["pos"]);
  assert.equal(c.logoUrl, "");
});
