"use server";
import { revalidatePath } from "next/cache";
import type { ExportFormat, ReportKind } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { buildReportDoc, executeRun } from "@/server/reports/build";
import { validateRange, type ReportDoc } from "@/server/reports/data";
import { SCHEDULE_PRESETS } from "@/server/reports/cron";

type Fail = { ok: false; error: string };
const KINDS: ReportKind[] = ["DSR", "MOM_EXECUTIVE", "PRODUCT_CREATIVE_MATRIX"];
const FORMATS: ExportFormat[] = ["XLSX", "CSV", "PDF"];
const NAMES: Record<string, string> = { DSR: "Daily Sales Report", MOM_EXECUTIVE: "Month-over-Month Executive View", PRODUCT_CREATIVE_MATRIX: "Product & Creative Matrix" };
const PREVIEW_ROWS = 200;
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const isKind = (k: string): k is ReportKind => (KINDS as string[]).includes(k);

async function definitionFor(orgId: string, kind: ReportKind) {
  const found = await db.reportDefinition.findFirst({ where: { orgId, kind }, orderBy: { createdAt: "asc" } });
  return found ?? db.reportDefinition.create({ data: { orgId, kind, name: NAMES[kind], config: {} } });
}

/** Everyone in the org can preview (VIEWER and up). Large tables are trimmed for the screen; downloads have everything. */
export async function previewReport(input: { kind: string; from: string; to: string }): Promise<{ ok: true; doc: ReportDoc } | Fail> {
  const ctx = await requireOrgContext();
  if (!isKind(input.kind)) return { ok: false, error: "Unknown report." };
  const bad = validateRange(input);
  if (bad) return { ok: false, error: bad };
  try {
    const doc = await buildReportDoc(ctx.orgId, input.kind, { from: input.from, to: input.to });
    return { ok: true, doc: { ...doc, tables: doc.tables.map((t) => ({ ...t, rows: t.rows.slice(0, PREVIEW_ROWS), note: t.rows.length > PREVIEW_ROWS ? `Showing the first ${PREVIEW_ROWS} of ${t.rows.length} rows. Download for everything.` : t.note })) } };
  } catch {
    return { ok: false, error: "We could not build this report right now. Please try again." };
  }
}

/** Builds and stores the file now, then the caller opens /api/reports/<runId>/download. */
export async function requestDownload(input: { kind: string; from: string; to: string; format: string }): Promise<{ ok: true; runId: string } | Fail> {
  const ctx = await requireOrgContext();
  if (!isKind(input.kind) || !(FORMATS as string[]).includes(input.format)) return { ok: false, error: "Unknown report or format." };
  const bad = validateRange(input);
  if (bad) return { ok: false, error: bad };
  const def = await definitionFor(ctx.orgId, input.kind);
  const run = await db.reportRun.create({
    data: { reportId: def.id, format: input.format as ExportFormat, periodStart: new Date(`${input.from}T00:00:00.000Z`), periodEnd: new Date(`${input.to}T00:00:00.000Z`) },
  });
  const res = await executeRun(run.id);
  if (!res.ok) return { ok: false, error: res.error ?? "We could not create the file. Please try again." };
  revalidatePath("/reports");
  return { ok: true, runId: run.id };
}

export interface ScheduleInput {
  id?: string;
  kind: string;
  preset: keyof typeof SCHEDULE_PRESETS;
  formats: string[];
  recipients: string[];
  webhookUrl?: string | null;
}

async function externalRecipients(orgId: string, emails: string[]): Promise<string[]> {
  const members = await db.membership.findMany({ where: { orgId }, select: { user: { select: { email: true } } } });
  const own = new Set(members.map((m) => m.user.email.toLowerCase()));
  return emails.filter((e) => !own.has(e.toLowerCase()));
}

/** MARKETER+ can schedule to teammates. ADMIN+ is needed for outside email addresses or a webhook. */
export async function saveSchedule(input: ScheduleInput): Promise<{ ok: true } | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need marketer access to schedule reports." };
  if (!isKind(input.kind)) return { ok: false, error: "Unknown report." };
  const preset = SCHEDULE_PRESETS[input.preset];
  if (!preset) return { ok: false, error: "Please pick how often to send it." };
  const formats = [...new Set(input.formats)].filter((f): f is ExportFormat => (FORMATS as string[]).includes(f));
  if (!formats.length) return { ok: false, error: "Pick at least one file type." };
  const recipients = [...new Set(input.recipients.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (recipients.length > 10) return { ok: false, error: "You can add up to 10 email addresses." };
  if (recipients.some((e) => !EMAIL.test(e))) return { ok: false, error: "One of the email addresses does not look right." };
  const webhookUrl = input.webhookUrl?.trim() || null;
  if (webhookUrl && !/^https:\/\//i.test(webhookUrl)) return { ok: false, error: "The sync link must start with https://." };
  if (!recipients.length && !webhookUrl) return { ok: false, error: "Add an email address or a sync link." };

  const existing = input.id
    ? await db.reportSchedule.findFirst({ where: { id: input.id, report: { orgId: ctx.orgId } } })
    : null;
  if (input.id && !existing) return { ok: false, error: "That schedule no longer exists." };
  const external = await externalRecipients(ctx.orgId, [...recipients, ...(existing?.recipients ?? [])]);
  if ((external.length || webhookUrl || existing?.webhookUrl) && !hasRole(ctx.role, "ADMIN")) {
    return { ok: false, error: "Only an admin can send reports outside your team or to a sync link." };
  }
  const def = await definitionFor(ctx.orgId, input.kind);
  const data = { cron: preset.cron, formats, recipients, webhookUrl, isEnabled: true };
  const saved = existing
    ? await db.reportSchedule.update({ where: { id: existing.id }, data: { ...data, reportId: def.id } })
    : await db.reportSchedule.create({ data: { ...data, reportId: def.id } });
  await logAudit({
    orgId: ctx.orgId, userId: ctx.userId, action: existing ? "report.schedule.updated" : "report.schedule.created",
    entity: "ReportSchedule", entityId: saved.id,
    before: existing ? { cron: existing.cron, recipients: existing.recipients, hasWebhook: !!existing.webhookUrl } : undefined,
    after: { cron: saved.cron, formats, recipients, hasWebhook: !!webhookUrl },
  });
  revalidatePath("/reports");
  return { ok: true };
}

export async function toggleSchedule(id: string, enabled: boolean): Promise<{ ok: true } | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need marketer access to change schedules." };
  const s = await db.reportSchedule.findFirst({ where: { id, report: { orgId: ctx.orgId } }, select: { id: true } });
  if (!s) return { ok: false, error: "That schedule no longer exists." };
  await db.reportSchedule.update({ where: { id }, data: { isEnabled: enabled } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: enabled ? "report.schedule.enabled" : "report.schedule.paused", entity: "ReportSchedule", entityId: id });
  revalidatePath("/reports");
  return { ok: true };
}

export async function deleteSchedule(id: string): Promise<{ ok: true } | Fail> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an admin can delete a schedule." };
  const s = await db.reportSchedule.findFirst({ where: { id, report: { orgId: ctx.orgId } }, select: { id: true, cron: true } });
  if (!s) return { ok: false, error: "That schedule no longer exists." };
  await db.reportSchedule.delete({ where: { id } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "report.schedule.deleted", entity: "ReportSchedule", entityId: id, before: { cron: s.cron } });
  revalidatePath("/reports");
  return { ok: true };
}
