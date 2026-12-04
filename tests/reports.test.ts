import assert from "node:assert/strict";
import { test } from "node:test";
import { toCsv } from "@/lib/reports/csv";
import { resolveDateRange } from "@/lib/view-params";

test("toCsv escapes quotes, commas and newlines", () => {
  assert.equal(toCsv(["a", "b"], [["x,y", 'say "hi"'], ["line\nbreak", 3]]), 'a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",3\r\n');
});

test("toCsv neutralises spreadsheet formulas", () => {
  const csv = toCsv(["v"], [["=HYPERLINK(1)"], ["+1"], ["@SUM"], [-5]]);
  assert.match(csv, /'=HYPERLINK\(1\)/);
  assert.match(csv, /'\+1/);
  assert.match(csv, /'@SUM/);
  assert.match(csv, /\r\n-5\r\n$/, "numeric negatives stay numeric");
});

test("resolveDateRange defaults to 7 days and derives the previous period", () => {
  const range = resolveDateRange(() => undefined, new Date("2026-03-10T15:00:00Z"));
  assert.equal(range.rangeStart.toISOString().slice(0, 10), "2026-03-04");
  assert.equal(range.periodDays, 7);
  assert.equal(range.previousRange.start.toISOString().slice(0, 10), "2026-02-25");
});

test("resolveDateRange caps ranges at 365 days and rejects invalid dates", () => {
  const params: Record<string, string> = { start: "2024-01-01", end: "2026-01-01" };
  const range = resolveDateRange((key) => params[key]);
  assert.equal(range.periodDays, 365);
  const invalid = resolveDateRange((key) => ({ start: "2026-02-30" })[key], new Date("2026-03-10T00:00:00Z"));
  assert.equal(invalid.rangeStart.toISOString().slice(0, 10), "2026-03-04");
});
