"use client";
import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Download, FileSpreadsheet, FileText, Loader2, RefreshCw, Table2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import type { ReportDoc } from "@/server/reports/data";
import { previewReport, requestDownload } from "@/app/(app)/reports/actions";
import { MiniPreview } from "./mini-preview";
import { PreviewTable } from "./preview-table";
import { ScheduleDialog } from "./schedule-dialog";

interface Props {
  kind: "DSR" | "MOM_EXECUTIVE" | "PRODUCT_CREATIVE_MATRIX";
  title: string;
  description: string;
  defaultFrom: string;
  defaultTo: string;
  /** MoM always covers whole months, so it has no date pickers. */
  fixedRange?: boolean;
  /** Today in the org timezone, for quick ranges. */
  today: string;
  canSchedule: boolean;
  isAdmin: boolean;
}

const FORMATS = [["XLSX", "Excel", FileSpreadsheet], ["CSV", "CSV", Table2], ["PDF", "PDF", FileText]] as const;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00.000Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export function ReportCard(p: Props) {
  const [from, setFrom] = useState(p.defaultFrom);
  const [to, setTo] = useState(p.defaultTo);
  const [doc, setDoc] = useState<ReportDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [tick, setTick] = useState(0);

  // Live mini-preview: reloads whenever the range changes (after a short pause while typing).
  useEffect(() => {
    if (!from || !to || from > to) return;
    let stale = false;
    setLoading(true);
    const t = window.setTimeout(() => {
      previewReport({ kind: p.kind, from, to })
        .then((r) => { if (stale) return; if (r.ok) { setDoc(r.doc); setError(null); } else { setDoc(null); setError(r.error); } })
        .catch(() => { if (!stale) { setDoc(null); setError("We could not build this report right now. Please try again."); } })
        .finally(() => { if (!stale) setLoading(false); });
    }, 350);
    return () => { stale = true; window.clearTimeout(t); };
  }, [p.kind, from, to, tick]);

  const download = useCallback((format: string, label: string) => {
    setBusy(format);
    setDone(null);
    requestDownload({ kind: p.kind, from, to, format })
      .then((r) => {
        if (r.ok) {
          setDone(format);
          toast.success(`${label} file is ready. Your download is starting.`);
          window.location.assign(`/api/reports/${r.runId}/download`);
        } else toast.error(r.error);
      })
      .catch(() => toast.error("We could not create the file. Please try again."))
      .finally(() => setBusy(null));
  }, [p.kind, from, to]);

  const quick = [["Last 7 days", addDays(p.today, -7), addDays(p.today, -1)], ["Last 30 days", addDays(p.today, -30), addDays(p.today, -1)], ["This month", `${p.today.slice(0, 7)}-01`, p.today]] as const;
  const badRange = !from || !to || from > to;
  const input = "rounded-lg border border-border bg-bg px-2.5 py-1.5 text-sm text-fg";
  const first = doc?.tables[0];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h3 className="text-base font-semibold">{p.title}</h3>
          <p className="text-sm text-muted">{p.description}</p>
        </div>
        {p.canSchedule && <ScheduleDialog kind={p.kind} title={p.title} isAdmin={p.isAdmin} />}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {p.fixedRange ? (
          <p className="rounded-lg bg-surface2 px-3 py-1.5 text-sm text-muted">Covers the last 6 months</p>
        ) : (
          <>
            <label className="text-xs text-muted">From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={`${input} mt-1 block`} /></label>
            <label className="text-xs text-muted">To<input type="date" value={to} min={from} max={p.today} onChange={(e) => setTo(e.target.value)} className={`${input} mt-1 block`} /></label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick ranges">
              {quick.map(([label, f, t]) => (
                <button key={label} type="button" aria-pressed={from === f && to === t} onClick={() => { setFrom(f); setTo(t); }}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${from === f && to === t ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-fg"}`}>{label}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {badRange && <p role="alert" className="text-sm text-danger">The start date must be on or before the end date.</p>}

      <div aria-live="polite" className="min-h-[7rem]">
        {loading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading preview"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-3/4" /></div>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
            <span className="flex-1 text-danger">{error}</span>
            <Button variant="secondary" onClick={() => setTick((t) => t + 1)}><RefreshCw size={14} aria-hidden /> Try again</Button>
          </div>
        ) : first ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted">Preview: {first.title}</p>
            <MiniPreview table={first} />
            {doc && doc.tables.length > 0 && (
              <button type="button" onClick={() => setFull((f) => !f)} aria-expanded={full} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                <ChevronDown size={14} className={`transition-transform ${full ? "rotate-180" : ""}`} aria-hidden />{full ? "Hide full preview" : `Show full preview (${doc.tables.length} ${doc.tables.length === 1 ? "table" : "tables"})`}
              </button>
            )}
          </div>
        ) : null}
      </div>
      {full && doc && <div className="space-y-5 border-t border-border pt-4">{doc.tables.map((t) => <PreviewTable key={t.title} table={t} />)}</div>}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <span className="mr-1 text-sm text-muted">Download</span>
        {FORMATS.map(([f, label, Icon]) => (
          <Button key={f} variant="secondary" onClick={() => download(f, label)} disabled={busy !== null || badRange}>
            {busy === f ? <Loader2 size={15} className="animate-spin" aria-hidden /> : done === f ? <Check size={15} className="text-success" aria-hidden /> : <Icon size={15} aria-hidden />}
            {busy === f ? "Preparing..." : label}
          </Button>
        ))}
        {busy && <span role="status" className="text-xs text-muted">Building your {busy === "XLSX" ? "Excel" : busy} file. This takes a few seconds.</span>}
        {!busy && done && <span className="inline-flex items-center gap-1 text-xs text-muted"><Download size={12} aria-hidden />Check your downloads folder</span>}
      </div>
    </Card>
  );
}
