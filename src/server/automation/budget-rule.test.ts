import test from "node:test";
import assert from "node:assert/strict";
import { BUDGET_PRESETS } from "./model";
import { formToRuleData, ruleToForm } from "./budget-rule";

test("form -> rule -> form round trips for both presets", () => {
  for (const p of BUDGET_PRESETS) {
    const d = formToRuleData(p.form);
    assert.equal(d.requireApproval, true);
    assert.equal(d.entityType, "CAMPAIGN");
    const back = ruleToForm({ ...d, platform: d.platform });
    assert.deepEqual(back, p.form);
  }
});
