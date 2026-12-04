export type CsvCell = string | number | boolean | null | undefined;

const formulaPrefix = /^[=+\-@\t\r]/;

function escapeCell(cell: CsvCell) {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return Number.isFinite(cell) ? String(cell) : "";
  let text = String(cell);
  // Prevent spreadsheet formula injection from synced, user-controlled text.
  if (typeof cell === "string" && formulaPrefix.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(header: string[], rows: CsvCell[][]) {
  return [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}
