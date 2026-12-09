import type { DashboardFilters } from "@/lib/metrics/types";
import { daysBetween, isValidDay } from "@/server/analytics/filters";

/** Column types drive number formats in every exporter and the UI preview. */
export type ColType = "text" | "date" | "inr" | "int" | "pct" | "x" | "dec";
export interface Col { key: string; label: string; type: ColType }
export type Cell = string | number | null;
export interface ReportTable {
  title: string;
  columns: Col[];
  rows: Record<string, Cell>[];
  note?: string;
}
/** Format-agnostic report. All exporters, the preview and the webhook payload are rendered from this. */
export interface ReportDoc {
  kind: "DSR" | "MOM_EXECUTIVE" | "PRODUCT_CREATIVE_MATRIX";
  title: string;
  subtitle: string;
  from: string;
  to: string;
  generatedAt: string;
  notes: [string, string][];
  tables: ReportTable[];
}

export interface RangeInput { from: string; to: string }
export const MAX_REPORT_DAYS = 400;

export function validateRange(r: RangeInput): string | null {
  if (!isValidDay(r.from) || !isValidDay(r.to)) return "Please pick a valid start and end date.";
  if (r.from > r.to) return "The start date must be on or before the end date.";
  if (daysBetween(r.from, r.to) >= MAX_REPORT_DAYS) return "Please pick a range of 13 months or less.";
  return null;
}

/** Same defaults as the dashboard so report numbers match it exactly. */
export function reportFilters(r: RangeInput): DashboardFilters {
  return {
    from: r.from,
    to: r.to,
    compare: "none",
    excludeFlagged: true,
    channels: ["META", "GOOGLE"],
    categories: ["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"],
    gstView: "excl",
    payment: "ALL",
  };
}

export const num = (v: unknown): number => (v == null ? 0 : Number(v));
export const fin = (v: number | null | undefined): number | null => (v == null || !Number.isFinite(v) ? null : v);

/** Relative change as a fraction; null when the base is zero/missing. */
export function relChange(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

export const STANDARD_NOTES: [string, string][] = [
  ["Sales source", "Shopify orders, excluding orders flagged by your exclusion rules."],
  ["Ad spend", "Ad platform spend excluding GST. Platform ROAS is as reported by Meta/Google."],
  ["Time zone", "Days follow your workspace time zone (Asia/Kolkata by default)."],
];
