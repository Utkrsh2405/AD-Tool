import test from "node:test";
import assert from "node:assert/strict";
import { buildCsv, csvEscape, toCsv } from "./csv";
import { formatCell } from "./format-cell";
import { loadVisibility, nextSort, resolveVisibility, saveVisibility, stableSort, storageKey } from "./use-table-state";
import { parseDateRange } from "@/lib/data/date-range";
import { validateSavedReport, findView } from "@/server/reports/views";

test("csv escapes commas, quotes, newlines, rupee sign", () => {
  assert.equal(csvEscape("a,b"), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape("₹1,24,000"), '"₹1,24,000"');
  assert.equal(csvEscape("x\ny"), '"x\ny"');
  assert.equal(csvEscape(null), "");
  assert.equal(csvEscape("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(csvEscape(-5), "-5");
});

test("csv rows use CRLF and totals", () => {
  assert.equal(toCsv(["a", "b"], [[1, "x,y"]]), 'a,b\r\n1,"x,y"');
  const out = buildCsv([{ header: "N", value: (r: { n: number }) => r.n }], [{ n: 1 }], ["Total"]);
  assert.equal(out, "N\r\n1\r\nTotal");
});

test("format cells use Indian numbering", () => {
  assert.equal(formatCell(1234567, "number"), "12,34,567");
  assert.equal(formatCell(1240000, "inr", { compact: true }), "₹12.4L");
  assert.equal(formatCell(0.256, "percent", { ratio: true }), "25.6%");
  assert.equal(formatCell(3.456, "multiplier"), "3.46x");
  assert.equal(formatCell(null, "inr"), "—");
  assert.equal(formatCell("abc", "number"), "—");
});

test("column visibility persists per table id and tolerates bad data", () => {
  const cols = [{ id: "a" }, { id: "b", defaultVisible: false }, { id: "c" }];
  const mem = new Map<string, string>();
  const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.deepEqual(loadVisibility(st, "t1", cols), { a: true, b: false, c: true });
  saveVisibility(st, "t1", { a: false, b: true, c: true });
  assert.deepEqual(loadVisibility(st, "t1", cols), { a: false, b: true, c: true });
  assert.deepEqual(loadVisibility(st, "t2", cols), { a: true, b: false, c: true });
  mem.set(storageKey("t3"), "{bad");
  assert.deepEqual(loadVisibility(st, "t3", cols), { a: true, b: false, c: true });
  assert.equal(Object.values(resolveVisibility(cols, { a: false, b: false, c: false })).some(Boolean), true);
});

test("sort is stable, nulls last in both directions", () => {
  const rows = [{ k: "a", v: 2 }, { k: "b", v: null }, { k: "c", v: 2 }, { k: "d", v: 5 }];
  assert.deepEqual(stableSort(rows, (r) => r.v, false).map((r) => r.k), ["a", "c", "d", "b"]);
  assert.deepEqual(stableSort(rows, (r) => r.v, true).map((r) => r.k), ["d", "a", "c", "b"]);
});

test("sort cycles desc, asc, off", () => {
  const a = nextSort(null, "x");
  assert.deepEqual(a, { id: "x", desc: true });
  const b = nextSort(a, "x");
  assert.deepEqual(b, { id: "x", desc: false });
  assert.equal(nextSort(b, "x"), null);
});

test("date range URL contract", () => {
  const sp = (q: string) => new URLSearchParams(q);
  assert.deepEqual(parseDateRange(sp("from=2026-11-01&to=2026-11-30&preset=custom")), { from: "2026-11-01", to: "2026-11-30", preset: "custom" });
  assert.equal(parseDateRange(sp("preset=7d"), new Date("2026-12-06T06:00:00Z")).preset, "7d");
  assert.equal(parseDateRange(sp("from=2026-12-05&to=2026-12-01")).preset, "30d");
});

test("saved report validation", () => {
  const ok = { name: "My", reportKey: "k", viewId: "v", from: "2026-12-01", to: "2026-12-05", columns: ["a"] };
  assert.equal(validateSavedReport(ok), null);
  assert.ok(validateSavedReport({ ...ok, name: " " }));
  assert.ok(validateSavedReport({ ...ok, columns: [] }));
  assert.equal(findView([{ id: "a", label: "A" }], "zz")?.id, "a");
});
