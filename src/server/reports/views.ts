/** Canned-view + saved-report definitions shared by ReportView screens. Pure types and helpers (no DB). */
export interface CannedView {
  id: string;
  label: string;
  /** Column ids to show; omitted = table defaults. */
  columns?: string[];
  sort?: { id: string; desc: boolean };
  /** Free-form filter payload interpreted by the screen. */
  filters?: Record<string, string | number | boolean | null>;
}

export interface SavedReportInput {
  name: string;
  reportKey: string;
  viewId: string;
  analyzeBy?: string;
  from: string;
  to: string;
  columns: string[];
  filters?: Record<string, unknown>;
}

export function validateSavedReport(i: SavedReportInput): string | null {
  if (!i.name.trim()) return "Give your report a name.";
  if (i.name.length > 80) return "Report names can be up to 80 characters.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.from) || !/^\d{4}-\d{2}-\d{2}$/.test(i.to) || i.from > i.to) return "Pick a valid date range.";
  if (!i.columns.length) return "Choose at least one column.";
  return null;
}

export function findView(views: CannedView[], id: string | null | undefined): CannedView | undefined {
  return views.find((v) => v.id === id) ?? views[0];
}
