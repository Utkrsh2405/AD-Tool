import { appOriginNoRequest } from "@/server/url";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { sendEmail, postWebhook } from "@/server/notify";
import { buildReportDoc, executeRun, type ReportConfig } from "./build";
import { cadenceOf, latestFire, periodFor } from "./cron";
import type { ReportDoc } from "./data";

export { cronMatches, latestFire, parseCron, periodFor, cadenceOf } from "./cron";

/** Renders one queued ReportRun (called by the worker and by the Download button). Never throws. */
export async function runReport(runId: string): Promise<void> {
  await executeRun(runId);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

async function digestHtml(doc: ReportDoc, names: string[], failed: number): Promise<string> {
  const link = `${await appOriginNoRequest()}/reports`;
  return [
    `<div style="font-family:system-ui,sans-serif;max-width:560px">`,
    `<h2 style="margin:0 0 4px">${esc(doc.title)}</h2>`,
    `<p style="color:#6b7280;margin:0 0 16px">${esc(doc.subtitle)}</p>`,
    names.length ? `<p>Attached: ${names.map(esc).join(", ")}.</p>` : "",
    failed ? `<p>${failed} file(s) could not be created. You can retry from the Reports page.</p>` : "",
    `<p><a href="${esc(link)}">Open Reports in AdPilot India</a></p>`,
    `</div>`,
  ].join("");
}

/** Compact JSON for Google Sheets / Apps Script. Rows are capped so the payload stays small. */
export function webhookPayload(doc: ReportDoc, scheduleId: string) {
  return {
    event: "report.ready",
    scheduleId,
    report: doc.title,
    kind: doc.kind,
    period: { from: doc.from, to: doc.to },
    generatedAt: doc.generatedAt,
    tables: doc.tables.map((t) => ({
      title: t.title,
      columns: t.columns.map((c) => ({ key: c.key, label: c.label, type: c.type })),
      rows: t.rows.slice(0, 1000).map((r) => t.columns.map((c) => r[c.key] ?? null)),
    })),
  };
}

/**
 * Runs every enabled schedule whose cron fired in the last 60 minutes (IST). Idempotent: a schedule is claimed by
 * compare-and-set on lastRunAt = the fire minute, so overlapping worker ticks cannot run it twice for the same period.
 */
export async function runDueSchedules(nowIso: string): Promise<{ ran: number }> {
  const now = new Date(nowIso);
  if (Number.isNaN(now.getTime())) return { ran: 0 };
  const schedules = await db.reportSchedule.findMany({ where: { isEnabled: true }, include: { report: true } });
  let ran = 0;
  for (const s of schedules) {
    let claimedFire: Date | null = null;
    try {
      const fire = latestFire(s.cron, now, 60);
      if (!fire || s.formats.length === 0) continue;
      const claimed = await db.reportSchedule.updateMany({
        where: { id: s.id, isEnabled: true, OR: [{ lastRunAt: null }, { lastRunAt: { lt: fire } }] },
        data: { lastRunAt: fire },
      });
      if (claimed.count === 0) continue;
      claimedFire = fire;
      ran++;
      const period = periodFor(cadenceOf(s.cron), fire);
      const cfg = (s.report.config ?? {}) as ReportConfig;
      let doc: ReportDoc | undefined;
      try { doc = await buildReportDoc(s.report.orgId, s.report.kind, period, cfg); } catch { doc = undefined; }

      const files: { filename: string; content: Buffer }[] = [];
      let failed = 0;
      for (const format of s.formats) {
        const run = await db.reportRun.create({
          data: { reportId: s.reportId, format, periodStart: new Date(`${period.from}T00:00:00.000Z`), periodEnd: new Date(`${period.to}T00:00:00.000Z`) },
        });
        const r = await executeRun(run.id, doc);
        if (r.ok && r.buffer && r.filename) files.push({ filename: r.filename, content: r.buffer });
        else failed++;
      }
      if (!doc) continue;
      if (s.recipients.length && files.length) {
        const res = await sendEmail({
          to: s.recipients,
          subject: `${doc.title}: ${doc.subtitle}`,
          html: await digestHtml(doc, files.map((f) => f.filename), failed),
          attachments: files,
        });
        if (!res.ok) console.warn("[reports] digest email not sent:", res.error);
      }
      if (s.webhookUrl) {
        const res = await postWebhook(s.webhookUrl, webhookPayload(doc, s.id));
        if (!res.ok) console.warn("[reports] webhook failed:", res.status ?? res.error);
      }
    } catch (e) {
      // Give the period back so the next tick (within the 60 minute look-back) can retry it.
      if (claimedFire) await db.reportSchedule.updateMany({ where: { id: s.id, lastRunAt: claimedFire }, data: { lastRunAt: s.lastRunAt } }).catch(() => undefined);
      console.error("[reports] schedule failed", s.id, e instanceof Error ? e.message : "unknown");
    }
  }
  return { ran };
}
