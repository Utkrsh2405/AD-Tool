import test from "node:test";
import assert from "node:assert/strict";
import { detectFatigue, type DayAdRow } from "./matrix";
import { pivot, monthWindows } from "./mom";
import { relChange } from "./data";
import { pdfValue } from "./export/pdf";

const day = (n: number) => `2026-03-${String(n).padStart(2, "0")}`;
function rows(id: string, ctrA: number, ctrB: number, fA: number, fB: number): DayAdRow[] {
  const out: DayAdRow[] = [];
  for (let d = 1; d <= 14; d++) {
    const a = d <= 7;
    out.push({ id, date: day(d), impressions: 1000, clicks: 1000 * (a ? ctrA : ctrB), spend: 100, frequency: a ? fA : fB });
  }
  return out;
}
test("fatigue flags rising frequency and falling CTR", () => {
  const r = detectFatigue(rows("c1", 0.02, 0.012, 1.5, 2.2), day(14));
  assert.equal(r.length, 1);
  assert.ok(Math.abs(r[0].ctrDrop - 0.4) < 1e-9);
});
test("no flag when CTR holds or frequency flat", () => {
  assert.equal(detectFatigue(rows("c", 0.02, 0.02, 1.5, 2.5), day(14)).length, 0);
  assert.equal(detectFatigue(rows("c", 0.02, 0.01, 2, 2), day(14)).length, 0);
});
test("fatigue needs minimum impressions", () => {
  const small = rows("c", 0.02, 0.01, 1.5, 2.5).map((r) => ({ ...r, impressions: 10 }));
  assert.equal(detectFatigue(small, day(14)).length, 0);
});
test("month windows", () => {
  const w = monthWindows("2026-03-10", 3);
  assert.deepEqual(w.map((x) => [x.month, x.from, x.to, x.partial]), [
    ["2026-01", "2026-01-01", "2026-01-31", false],
    ["2026-02", "2026-02-01", "2026-02-28", false],
    ["2026-03", "2026-03-01", "2026-03-10", true],
  ]);
});
test("pivot keeps top 10 and ignores months outside window", () => {
  const input = Array.from({ length: 12 }, (_, i) => ({ m: "2026-03", key: `k${i}`, label: `L${i}`, v: i }));
  input.push({ m: "2025-01", key: "old", label: "old", v: 999 });
  const p = pivot(input, ["2026-03"]);
  assert.equal(p.length, 10);
  assert.equal(p[0].label, "L11");
});
test("relChange and pdf amounts", () => {
  assert.equal(relChange(120, 100), 0.2);
  assert.equal(relChange(5, 0), null);
  assert.equal(pdfValue(1240000, "inr"), "Rs 12.4L");
  assert.equal(pdfValue(25000000, "inr"), "Rs 2.5Cr");
  assert.equal(pdfValue(8450, "inr"), "Rs 8,450");
  assert.equal(pdfValue(null, "inr"), "-");
});
