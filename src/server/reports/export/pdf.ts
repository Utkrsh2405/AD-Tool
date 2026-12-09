import PDFDocument from "pdfkit";
import type { Cell, Col, ReportDoc, ReportTable } from "../data";

/**
 * PDF amounts are written as "Rs 12.4L" / "Rs 1.2Cr": pdfkit's built-in fonts have no rupee glyph and we ship no font files.
 */
export function pdfValue(v: Cell, type: Col["type"]): string {
  if (v == null) return "-";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "-";
  switch (type) {
    case "inr": {
      const a = Math.abs(v);
      const s = v < 0 ? "-" : "";
      const t = (x: number) => x.toFixed(1).replace(/\.0$/, "");
      if (a >= 1e7) return `${s}Rs ${t(a / 1e7)}Cr`;
      if (a >= 1e5) return `${s}Rs ${t(a / 1e5)}L`;
      return `${s}Rs ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(a)}`;
    }
    case "pct": return `${(v * 100).toFixed(1)}%`;
    case "x": return `${v.toFixed(2)}x`;
    case "dec": return v.toFixed(2);
    case "int": return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(v);
    default: return String(v);
  }
}

const MARGIN = 28;
const MAX_COLS = 9; // data columns per band; wider tables are split into bands that repeat the first column
const ROW_H = 15;

function bands(cols: Col[]): Col[][] {
  if (cols.length <= MAX_COLS + 1) return [cols];
  const [first, ...rest] = cols;
  const out: Col[][] = [];
  for (let i = 0; i < rest.length; i += MAX_COLS) out.push([first, ...rest.slice(i, i + MAX_COLS)]);
  return out;
}

export function toPdf(doc: ReportDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", layout: "landscape", margin: MARGIN, bufferPages: true, info: { Title: doc.title, Author: "AdPilot India" } });
    const chunks: Buffer[] = [];
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const width = pdf.page.width - MARGIN * 2;
    const bottom = () => pdf.page.height - MARGIN - 16;

    pdf.font("Helvetica-Bold").fontSize(16).fillColor("#111827").text(doc.title, MARGIN, MARGIN);
    pdf.font("Helvetica").fontSize(9).fillColor("#6b7280").text(`${doc.subtitle}  |  Generated ${doc.generatedAt.slice(0, 16).replace("T", " ")} UTC`);
    pdf.moveDown(0.8);

    const drawBand = (t: ReportTable, cols: Col[], label: string) => {
      const colW = [Math.min(150, width * 0.22), ...cols.slice(1).map(() => 0)];
      const rest = (width - colW[0]) / Math.max(1, cols.length - 1);
      for (let i = 1; i < cols.length; i++) colW[i] = rest;
      const header = () => {
        let y = pdf.y;
        pdf.rect(MARGIN, y, width, ROW_H + 6).fill("#1f2937");
        let x = MARGIN;
        pdf.font("Helvetica-Bold").fontSize(6.5).fillColor("#ffffff");
        cols.forEach((c, i) => {
          pdf.text(c.label, x + 3, y + 3, { width: colW[i] - 6, height: ROW_H, align: i === 0 ? "left" : "right", ellipsis: true });
          x += colW[i];
        });
        pdf.y = y + ROW_H + 8;
      };
      pdf.font("Helvetica-Bold").fontSize(10).fillColor("#111827").text(label, MARGIN, pdf.y);
      pdf.moveDown(0.3);
      header();
      t.rows.forEach((row, ri) => {
        if (pdf.y + ROW_H > bottom()) { pdf.addPage(); header(); }
        const y = pdf.y;
        if (ri % 2 === 1) pdf.rect(MARGIN, y - 2, width, ROW_H).fill("#f3f4f6");
        const isTotal = row[t.columns[0].key] === "Total";
        pdf.font(isTotal ? "Helvetica-Bold" : "Helvetica").fontSize(7).fillColor("#111827");
        let x = MARGIN;
        cols.forEach((c, i) => {
          pdf.text(pdfValue(row[c.key] ?? null, c.type), x + 3, y, { width: colW[i] - 6, height: ROW_H - 3, align: i === 0 ? "left" : "right", ellipsis: true, lineBreak: false });
          x += colW[i];
        });
        pdf.y = y + ROW_H;
      });
      pdf.moveDown(1);
    };

    for (const t of doc.tables) {
      if (pdf.y + 60 > bottom()) pdf.addPage();
      const bs = bands(t.columns);
      bs.forEach((cols, i) => {
        if (i > 0 && pdf.y + 60 > bottom()) pdf.addPage();
        drawBand(t, cols, bs.length > 1 ? `${t.title} (part ${i + 1} of ${bs.length})` : t.title);
      });
      if (t.note) pdf.font("Helvetica").fontSize(7).fillColor("#6b7280").text(t.note, MARGIN, pdf.y);
    }

    pdf.addPage();
    pdf.font("Helvetica-Bold").fontSize(12).fillColor("#111827").text("Notes", MARGIN, MARGIN);
    pdf.moveDown(0.5);
    for (const [k, v] of doc.notes) {
      pdf.font("Helvetica-Bold").fontSize(8).fillColor("#111827").text(k, { continued: true });
      pdf.font("Helvetica").fillColor("#374151").text(`  ${v}`);
    }
    pdf.font("Helvetica").fontSize(8).fillColor("#6b7280").text("Amounts are shown in Rs; L = lakh (1,00,000), Cr = crore (1,00,00,000).");

    const range = pdf.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pdf.switchToPage(range.start + i);
      pdf.font("Helvetica").fontSize(7).fillColor("#9ca3af");
      // lineBreak:false stops pdfkit from adding a new page when writing inside the bottom margin.
      pdf.text(`AdPilot India  |  ${doc.title}  |  Page ${i + 1} of ${range.count}`, MARGIN, pdf.page.height - MARGIN + 4, { width, align: "center", lineBreak: false });
    }
    pdf.end();
  });
}
