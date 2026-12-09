/** Pure CSV helpers. Numbers are exported raw (no Indian grouping) so spreadsheets can compute on them. */
export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Neutralise spreadsheet formula injection for text that starts with a formula char.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
}

/** Money and multipliers are exported to 2 decimals (no float noise like 5.416694347050501); ratios keep full precision. */
export function csvNumber(v: unknown, format?: string): unknown {
  return typeof v === "number" && Number.isFinite(v) && (format === "inr" || format === "multiplier") ? Math.round(v * 100) / 100 : v;
}

export interface CsvColumn<T> { header: string; value: (row: T) => unknown }

export function buildCsv<T>(columns: CsvColumn<T>[], rows: T[], totals?: Array<unknown>): string {
  const body = rows.map((r) => columns.map((c) => c.value(r)));
  if (totals) body.push(totals);
  return toCsv(columns.map((c) => c.header), body);
}

/** UTF-8 BOM so Excel renders the rupee sign correctly. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
