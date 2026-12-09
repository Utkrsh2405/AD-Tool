/** CSV export with spreadsheet formula-injection neutralisation. Pure. */

/** Prefixes a quote when a text value could be executed as a formula by Excel / Sheets. */
export function neutraliseFormula(s: string): string {
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) return `'${s}`;
  return s;
}

export function safeCsvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = neutraliseFormula(String(v));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toSafeCsv(headers: string[], rows: Record<string, string>[]): string {
  const head = headers.map(safeCsvCell).join(",");
  const body = rows.map((r) => headers.map((h) => safeCsvCell(r[h])).join(","));
  return [head, ...body].join("\r\n");
}

/** Safe file name for Content-Disposition. */
export function safeFilename(name: string, ext = "csv"): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "feed";
  return `${base}.${ext}`;
}
