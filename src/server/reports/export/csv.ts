import type { Cell, ColType, ReportDoc } from "../data";

/**
 * CSV-injection guard: a cell that starts with = + - @ tab or CR can be run as a formula by Excel/Sheets,
 * so it is prefixed with a single quote. Genuine negative numbers are written as numbers, not text, so they are not touched.
 */
export function guardCell(s: string): string {
  return /^[=+\-@\t\r\n]/.test(s) ? `'${s}` : s;
}

/** RFC 4180 quoting: wrap in quotes when the value has a comma, quote or line break; double inner quotes. */
export function quoteField(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvText(s: string): string {
  return quoteField(guardCell(s));
}

const r = (n: number, d: number) => String(Math.round(n * 10 ** d) / 10 ** d);

/** Machine-friendly values (no currency signs) so the CSV opens as numbers. Percents are written as 0-100. */
export function csvValue(v: Cell, type: ColType): string {
  if (v == null) return "";
  if (typeof v === "string") return csvText(v);
  if (!Number.isFinite(v)) return "";
  if (type === "pct") return r(v * 100, 2);
  if (type === "inr" || type === "x" || type === "dec") return r(v, 2);
  return r(v, 0);
}

/** UTF-8 with BOM (so Excel reads rupee signs and Hindi names correctly). Multiple tables are separated by a blank line. */
export function toCsv(doc: ReportDoc): Buffer {
  const lines: string[] = [csvText(doc.title), csvText(doc.subtitle), ""];
  doc.tables.forEach((t, i) => {
    if (i > 0) lines.push("");
    if (doc.tables.length > 1) lines.push(csvText(t.title));
    lines.push(t.columns.map((c) => csvText(c.type === "pct" ? `${c.label} (%)` : c.label)).join(","));
    for (const row of t.rows) lines.push(t.columns.map((c) => csvValue(row[c.key] ?? null, c.type)).join(","));
  });
  return Buffer.from("﻿" + lines.join("\r\n") + "\r\n", "utf8");
}
