import test from "node:test";
import assert from "node:assert/strict";
import { csvText, csvValue, guardCell, quoteField, toCsv } from "./csv";
import type { ReportDoc } from "../data";

test("guard prefixes formula starters", () => {
  for (const s of ["=1+1", "+91", "-5", "@SUM(A1)", "\tx", "\rx"]) assert.equal(guardCell(s), `'${s}`);
  assert.equal(guardCell("Saree"), "Saree");
  assert.equal(guardCell("a=b"), "a=b");
});
test("quoting follows RFC 4180", () => {
  assert.equal(quoteField("a,b"), '"a,b"');
  assert.equal(quoteField('say "hi"'), '"say ""hi"""');
  assert.equal(quoteField("line1\nline2"), '"line1\nline2"');
  assert.equal(quoteField("plain"), "plain");
});
test("guard then quote", () => {
  assert.equal(csvText('=HYPERLINK("x","y")'), `"'=HYPERLINK(""x"",""y"")"`);
});
test("numbers are not text-guarded, negatives stay numeric", () => {
  assert.equal(csvValue(-1250.456, "inr"), "-1250.46");
  assert.equal(csvValue(0.1234, "pct"), "12.34");
  assert.equal(csvValue(null, "inr"), "");
  assert.equal(csvValue(Number.NaN, "x"), "");
  assert.equal(csvValue("-evil", "text"), "'-evil");
});
test("toCsv has BOM, CRLF, header and guarded rows", () => {
  const doc: ReportDoc = {
    kind: "DSR", title: "T", subtitle: "S", from: "2026-01-01", to: "2026-01-02", generatedAt: "x", notes: [],
    tables: [{ title: "A", columns: [{ key: "n", label: "Name", type: "text" }, { key: "v", label: "Rate", type: "pct" }], rows: [{ n: "=cmd", v: 0.5 }] }],
  };
  const s = toCsv(doc).toString("utf8");
  assert.ok(s.startsWith("﻿"));
  assert.ok(s.includes("Name,Rate (%)\r\n'=cmd,50\r\n"));
});
