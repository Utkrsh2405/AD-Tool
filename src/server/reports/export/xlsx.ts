import ExcelJS from "exceljs";
import type { ColType, ReportDoc } from "../data";
import { guardCell } from "./csv";

/** Indian digit grouping (12,34,567): Excel conditional sections switch grouping at 1 lakh and 1 crore. */
const indian = (prefix: string) =>
  `[>=10000000]${prefix}##\\,##\\,##\\,##0;[>=100000]${prefix}##\\,##\\,##0;${prefix}##\,##0`;
export const INR_FORMAT = indian('"₹"');
const FORMATS: Record<ColType, string | undefined> = {
  text: undefined,
  date: undefined,
  inr: INR_FORMAT,
  int: indian(""),
  pct: "0.0%",
  x: '0.00"x"',
  dec: "#,##0.00",
};

function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[\\/?*[\]:]/g, " ").slice(0, 28).trim() || "Sheet";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

export async function toXlsx(doc: ReportDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "AdPilot India";
  wb.created = new Date(doc.generatedAt);
  const used = new Set<string>(["notes"]);

  for (const t of doc.tables) {
    const ws = wb.addWorksheet(sheetName(t.title, used), { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = t.columns.map((c) => ({
      header: c.label,
      key: c.key,
      width: Math.max(12, Math.min(40, c.label.length + 4, c.type === "text" ? 40 : 18)),
      style: { numFmt: FORMATS[c.type] },
    }));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
    head.alignment = { vertical: "middle", wrapText: true };
    head.height = 32;
    for (const row of t.rows) {
      const added = ws.addRow(
        Object.fromEntries(t.columns.map((c) => {
          const v = row[c.key] ?? null;
          return [c.key, typeof v === "string" ? guardCell(v) : v];
        })),
      );
      if (row[t.columns[0].key] === "Total") added.font = { bold: true };
    }
    t.columns.forEach((c, i) => {
      if (c.type !== "text" && c.type !== "date") ws.getColumn(i + 1).alignment = { horizontal: "right" };
    });
  }

  const notes = wb.addWorksheet("Notes");
  notes.columns = [{ width: 24 }, { width: 100 }];
  const entries: [string, string][] = [
    ["Report", doc.title],
    ["Period", `${doc.from} to ${doc.to}`],
    ["Generated at", doc.generatedAt],
    ...doc.notes,
  ];
  for (const [k, v] of entries) {
    const row = notes.addRow([k, guardCell(v)]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
