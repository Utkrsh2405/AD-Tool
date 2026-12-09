import test from "node:test";
import assert from "node:assert/strict";
import { BUDGET_PRESETS, MANAGED_RULES, normalizeIndianMobile, parseExtras, parseWhatsappNumbers, validateBudgetForm, cooldownForFrequency } from "./model";

test("normalizeIndianMobile accepts common formats", () => {
  assert.equal(normalizeIndianMobile("98765 43210"), "+919876543210");
  assert.equal(normalizeIndianMobile("+91-98765-43210"), "+919876543210");
  assert.equal(normalizeIndianMobile("09876543210"), "+919876543210");
  assert.equal(normalizeIndianMobile("919876543210"), "+919876543210");
});
test("normalizeIndianMobile rejects bad numbers", () => {
  assert.equal(normalizeIndianMobile("5876543210"), null);
  assert.equal(normalizeIndianMobile("98765"), null);
  assert.equal(normalizeIndianMobile("+1 415 555 0100"), null);
  assert.equal(normalizeIndianMobile("abcdefghij"), null);
});
test("parseWhatsappNumbers dedupes, flags invalid and too many", () => {
  const r = parseWhatsappNumbers("9876543210, +919876543210; 12345\n9123456780");
  assert.deepEqual(r.numbers, ["+919876543210", "+919123456780"]);
  assert.deepEqual(r.invalid, ["12345"]);
  assert.equal(r.tooMany, false);
  const six = parseWhatsappNumbers("9000000001,9000000002,9000000003,9000000004,9000000005,9000000006");
  assert.equal(six.tooMany, true);
});
test("parseExtras defaults are safe", () => {
  const e = parseExtras(undefined);
  assert.equal(e.whatsapp.enabled, false);
  assert.equal(e.creative.autoApply, false);
  assert.equal(e.creative.frequency, "EVERY_DAY");
  assert.equal(parseExtras({ creative: { frequency: "bogus" } }).creative.frequency, "EVERY_DAY");
});
test("presets validate and require approval", () => {
  for (const p of BUDGET_PRESETS) {
    assert.equal(validateBudgetForm(p.form, 100000), null, p.key);
    assert.equal(p.form.requireApproval, true);
  }
});
test("budget validation guards", () => {
  const f = { ...BUDGET_PRESETS[0]!.form };
  assert.match(validateBudgetForm({ ...f, maxBudget: null }, 100000) ?? "", /maximum/i);
  assert.match(validateBudgetForm({ ...f, maxBudget: 200000 }, 100000) ?? "", /between/);
  assert.match(validateBudgetForm({ ...f, changePct: 60, maxBudget: null }, 100000) ?? "", /50%/);
  const d = { ...BUDGET_PRESETS[1]!.form };
  assert.match(validateBudgetForm({ ...d, changePct: 100 }, 100000) ?? "", /100%/);
  assert.match(validateBudgetForm({ ...d, minBudget: 900, maxBudget: 500 }, 100000) ?? "", /lower than/);
});
test("managed rules have unique keys", () => {
  const keys = Object.values(MANAGED_RULES).map((r) => r.managedKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(cooldownForFrequency("WEEKLY"), 168);
});
