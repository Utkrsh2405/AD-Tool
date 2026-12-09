/** Run-log CSV (pure). One row per RuleRun. */

export interface RunLogRow {
  createdAt: Date;
  ruleName: string;
  entityType: string;
  entityName: string | null;
  entityExtId: string;
  status: string;
  message: string | null;
  snapshot: unknown;
  approvedById?: string | null;
  appliedAt?: Date | null;
}

export const RUN_LOG_HEADER = [
  "Date and time (IST)", "Rule", "Applies to", "Item", "Item id", "What triggered it", "Action", "Status", "Applied at (IST)",
  "Estimated spend saved (INR, estimate)", "Details", "Approved by (user id)",
] as const;

const STATUS_TEXT: Record<string, string> = {
  PENDING_APPROVAL: "Waiting for approval", APPLIED: "Done", FAILED: "Failed", SKIPPED: "Skipped", EVALUATED_NO_MATCH: "No match",
};
const ACTION_TEXT: Record<string, string> = {
  EXCLUDE: "Exclude from ads", INCLUDE: "Put back into ads", ALERT: "Alert only", PAUSE: "Pause", ENABLE: "Turn on", NOTIFY_ONLY: "Alert only",
  BUDGET_INCREASE_PCT: "Raise budget", BUDGET_DECREASE_PCT: "Lower budget", SET_BUDGET: "Set budget",
};

export function istStamp(d: Date): string {
  return new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}

/** Escapes a CSV cell and neutralises spreadsheet formulas (=, +, -, @) so an exported name can never run as one. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

interface SnapLike {
  productAction?: string;
  action?: { type?: string };
  conditions?: { text?: string; actual?: number | null }[];
  estSavedSpend?: number;
  budget?: { current?: number; proposed?: number };
}

export function runLogRow(r: RunLogRow): string[] {
  const snap = (r.snapshot && typeof r.snapshot === "object" ? r.snapshot : {}) as SnapLike;
  const trig = (snap.conditions ?? []).map((c) => `${c.text ?? ""}${c.actual != null ? ` (actual ${Math.round(c.actual * 100) / 100})` : ""}`).join("; ");
  const actionKey = snap.productAction ?? snap.action?.type ?? "";
  let action = ACTION_TEXT[actionKey] ?? actionKey;
  if (snap.budget?.current != null && snap.budget.proposed != null) action += ` (${snap.budget.current} to ${snap.budget.proposed})`;
  return [
    istStamp(r.createdAt), r.ruleName, r.entityType, r.entityName ?? r.entityExtId, r.entityExtId, trig, action,
    STATUS_TEXT[r.status] ?? r.status, r.appliedAt ? istStamp(r.appliedAt) : "",
    snap.estSavedSpend != null && snap.productAction === "EXCLUDE" ? String(snap.estSavedSpend) : "",
    r.message ?? "", r.approvedById ?? "",
  ];
}

export function buildRunLogCsv(rows: RunLogRow[]): string {
  const lines = [RUN_LOG_HEADER as readonly string[], ...rows.map(runLogRow)].map((cells) => cells.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`; // BOM so Excel opens rupee signs and Hindi names correctly
}
