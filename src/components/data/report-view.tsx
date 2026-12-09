"use client";
import { useState, useTransition, type ReactNode } from "react";
import { BarChart3, Save, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useDateRange } from "@/lib/data/use-date-range";
import { findView, type CannedView, type SavedReportInput } from "@/server/reports/views";
import { DataTable, type DataTableProps } from "./data-table";

export interface ReportViewProps<T> extends Omit<DataTableProps<T>, "id"> {
  reportKey: string;
  title?: string;
  views?: CannedView[];
  /** Selected canned view id (controlled by the screen, which re-queries rows). */
  viewId?: string;
  onViewChange?: (id: string) => void;
  /** "Analyze by" selector slot (e.g. product / age / region). */
  analyzeBySlot?: ReactNode;
  analyzeBy?: string;
  /** Server action; resolve to {ok:false,error} to show a friendly error. */
  onSaveReport?: (input: SavedReportInput) => Promise<{ ok: boolean; error?: string } | void>;
  scheduleSlot?: ReactNode;
  /** When provided, a Table/Chart toggle appears and the chart slot renders in chart mode. */
  chartSlot?: ReactNode;
}

export function ReportView<T>({ reportKey, title, views = [], viewId, onViewChange, analyzeBySlot, analyzeBy, onSaveReport, scheduleSlot, chartSlot, ...table }: ReportViewProps<T>) {
  const range = useDateRange();
  const [mode, setMode] = useState<"table" | "chart">("table");
  const [pending, start] = useTransition();
  const view = findView(views, viewId);

  function save() {
    if (!onSaveReport) return;
    const name = window.prompt("Name this report");
    if (!name) return;
    const input: SavedReportInput = {
      name, reportKey, viewId: view?.id ?? "default", analyzeBy, from: range.from, to: range.to,
      columns: table.columns.map((c) => c.id),
    };
    start(async () => {
      try {
        const r = await onSaveReport(input);
        if (r && !r.ok) toast.error(r.error ?? "Could not save this report.");
        else toast.success("Report saved");
      } catch {
        toast.error("Could not save this report. Please try again.");
      }
    });
  }

  const seg = (on: boolean) => `px-2.5 py-1.5 ${on ? "bg-surface2 text-fg" : "text-muted"}`;
  return (
    <section aria-label={title ?? "Report"} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {title && <h2 className="mr-auto text-base font-semibold">{title}</h2>}
        <span className="text-xs text-muted">{range.from} to {range.to}</span>
        {analyzeBySlot}
        {chartSlot && (
          <div role="group" aria-label="View as" className="inline-flex overflow-hidden rounded-lg border border-border">
            <button type="button" aria-pressed={mode === "table"} aria-label="Table view" onClick={() => setMode("table")} className={seg(mode === "table")}><Table2 aria-hidden className="h-4 w-4" /></button>
            <button type="button" aria-pressed={mode === "chart"} aria-label="Chart view" onClick={() => setMode("chart")} className={seg(mode === "chart")}><BarChart3 aria-hidden className="h-4 w-4" /></button>
          </div>
        )}
        {scheduleSlot}
        {onSaveReport && (
          <Button variant="secondary" onClick={save} disabled={pending}><Save aria-hidden className="h-4 w-4" /> Save report</Button>
        )}
      </div>
      {views.length > 1 && (
        <Tabs label="Report views" items={views.map((v) => ({ id: v.id, label: v.label }))} value={view?.id ?? views[0].id} onChange={(id) => onViewChange?.(id)} />
      )}
      {mode === "chart" && chartSlot ? chartSlot : <DataTable id={reportKey} {...table} />}
    </section>
  );
}
