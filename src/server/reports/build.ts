import type { ExportFormat, ReportKind } from "@prisma/client";
import { db } from "@/server/db";
import { putObject } from "@/server/storage";
import { dateToDay } from "@/server/analytics/filters";
import { validateRange, type RangeInput, type ReportDoc } from "./data";
import { buildDsr, dsrToDoc } from "./dsr";
import { buildMomExecutive, momToDoc } from "./mom";
import { buildProductCreativeMatrix, matrixToDoc } from "./matrix";
import { toCsv } from "./export/csv";
import { toXlsx } from "./export/xlsx";
import { toPdf } from "./export/pdf";

export interface ReportConfig { months?: number; wasteThreshold?: number }

/** Builds the format-agnostic document for a report kind. Throws on invalid input (callers turn that into FAILED). */
export async function buildReportDoc(orgId: string, kind: ReportKind, range: RangeInput, config: ReportConfig = {}): Promise<ReportDoc> {
  const bad = validateRange(range);
  if (bad) throw new Error(bad);
  const at = new Date().toISOString();
  switch (kind) {
    case "DSR": return dsrToDoc(await buildDsr(orgId, range), at);
    case "MOM_EXECUTIVE": return momToDoc(await buildMomExecutive(orgId, { months: config.months }), range, at);
    case "PRODUCT_CREATIVE_MATRIX":
      return matrixToDoc(await buildProductCreativeMatrix(orgId, range, { wasteThreshold: config.wasteThreshold }), at);
    default: throw new Error("This report type is not available yet.");
  }
}

export const FORMAT_META: Record<ExportFormat, { ext: string; mime: string }> = {
  XLSX: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  CSV: { ext: "csv", mime: "text/csv; charset=utf-8" },
  PDF: { ext: "pdf", mime: "application/pdf" },
};

export async function renderDoc(doc: ReportDoc, format: ExportFormat): Promise<Buffer> {
  if (format === "XLSX") return toXlsx(doc);
  if (format === "CSV") return toCsv(doc);
  return toPdf(doc);
}

export function reportFileName(doc: Pick<ReportDoc, "title" | "from" | "to">, format: ExportFormat): string {
  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug}_${doc.from}_to_${doc.to}.${FORMAT_META[format].ext}`;
}

/** Never put raw errors in front of users: keep a short, token-free message. */
function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  if (/valid start|start date|13 months|not available/.test(m)) return m;
  return "We could not build this report. Please try again, and contact support if it keeps failing.";
}

export interface ExecResult { ok: boolean; filename?: string; buffer?: Buffer; error?: string; doc?: ReportDoc }

/** Renders one ReportRun. Sets RUNNING then SUCCESS/FAILED. Never throws. `doc` may be reused across formats of one schedule. */
export async function executeRun(runId: string, doc?: ReportDoc): Promise<ExecResult> {
  try {
    const run = await db.reportRun.findUnique({ where: { id: runId }, include: { report: true } });
    if (!run) return { ok: false, error: "Report run not found." };
    try {
      await db.reportRun.update({ where: { id: runId }, data: { status: "RUNNING", error: null } });
      const range = { from: dateToDay(run.periodStart), to: dateToDay(run.periodEnd) };
      const cfg = (run.report.config ?? {}) as ReportConfig;
      const d = doc ?? (await buildReportDoc(run.report.orgId, run.report.kind, range, cfg));
      const buffer = await renderDoc(d, run.format);
      const key = `reports/${run.report.orgId}/${run.id}.${FORMAT_META[run.format].ext}`;
      await putObject(key, buffer, FORMAT_META[run.format].mime.split(";")[0]);
      await db.reportRun.update({ where: { id: runId }, data: { status: "SUCCESS", fileUrl: key, error: null } });
      return { ok: true, filename: reportFileName(d, run.format), buffer, doc: d };
    } catch (e) {
      const error = friendly(e);
      console.error("[reports] run failed", runId, e instanceof Error ? e.message : "unknown");
      await db.reportRun.update({ where: { id: runId }, data: { status: "FAILED", error } }).catch(() => undefined);
      return { ok: false, error };
    }
  } catch {
    return { ok: false, error: "Report run failed." };
  }
}
