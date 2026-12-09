import test from "node:test";
import assert from "node:assert/strict";
import { convertFromInr, currencyNote, formatMoney, isRateStale, validateReportCurrency, type ReportCurrencyConfig } from "./currency";

const usd: ReportCurrencyConfig = { currency: "USD", inrPerUnit: 84, rateDate: "2026-12-01" };
const inr: ReportCurrencyConfig = { currency: "INR", inrPerUnit: null, rateDate: null };

test("converts INR to USD by dividing", () => {
  assert.equal(convertFromInr(8400, usd), 100);
  assert.equal(convertFromInr(8400, inr), 8400);
});
test("INR config formats as rupees", () => {
  assert.equal(formatMoney(123456, inr), "₹1,23,456");
});
test("USD config formats with dollar sign", () => {
  assert.equal(formatMoney(8400, usd), "$100");
});
test("missing rate falls back to INR", () => {
  assert.equal(formatMoney(1000, { currency: "EUR", inrPerUnit: null, rateDate: null }), "₹1,000");
});
test("validation", () => {
  assert.equal(validateReportCurrency(inr, "2026-12-08"), null);
  assert.equal(validateReportCurrency(usd, "2026-12-08"), null);
  assert.ok(validateReportCurrency({ ...usd, inrPerUnit: null }, "2026-12-08"));
  assert.ok(validateReportCurrency({ ...usd, inrPerUnit: -3 }, "2026-12-08"));
  assert.ok(validateReportCurrency({ ...usd, rateDate: "2027-01-01" }, "2026-12-08"));
  assert.ok(validateReportCurrency({ ...usd, rateDate: "nope" }, "2026-12-08"));
});
test("stale after 30 days and note", () => {
  assert.equal(isRateStale(usd, "2026-12-08"), false);
  assert.equal(isRateStale(usd, "2027-01-15"), true);
  assert.equal(isRateStale(inr, "2027-01-15"), false);
  assert.match(currencyNote(usd) ?? "", /display conversion only/);
  assert.equal(currencyNote(inr), null);
});
