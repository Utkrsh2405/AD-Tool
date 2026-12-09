"use client";
import { useRef, useState, type DragEvent } from "react";
import { FileUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { csvToTable, type ParsedTable } from "@/lib/studio/csv";
import { formatNumberIndian } from "@/lib/format";

export interface CsvResult extends ParsedTable { fileName: string; invalidRowIndexes: number[] }

/**
 * Reads a CSV in the browser. Nothing is uploaded here: the parent decides what to send.
 * Send rows to our server only over the preview/confirm action; the server hashes them in memory and never stores raw values.
 * `isRowValid` marks rows the parent considers unusable so the counts show up before upload.
 */
export function CsvDropzone({ onParsed, isRowValid, maxRows = 500_000, maxBytes = 50 * 1024 * 1024, label = "Customer file (CSV)" }: {
  onParsed: (r: CsvResult | null) => void;
  isRowValid?: (row: Record<string, string>) => boolean;
  maxRows?: number; maxBytes?: number; label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [info, setInfo] = useState<{ name: string; total: number; invalid: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function handle(file: File | undefined) {
    setErr(null);
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) { setErr("Please choose a .csv file. In Excel use Save As, then CSV."); return; }
    if (file.size > maxBytes) { setErr(`That file is too big. Keep it under ${Math.round(maxBytes / 1048576)} MB.`); return; }
    const t = csvToTable(await file.text());
    if (t.headers.length === 0 || t.rows.length === 0) { setErr("The file looks empty. The first row should be column names."); setInfo(null); onParsed(null); return; }
    if (t.rows.length > maxRows) { setErr(`That file has more than ${formatNumberIndian(maxRows)} rows. Split it into smaller files.`); return; }
    const invalidRowIndexes = isRowValid ? t.rows.flatMap((r, i) => (isRowValid(r) ? [] : [i])) : [];
    setInfo({ name: file.name, total: t.rows.length, invalid: invalidRowIndexes.length });
    onParsed({ ...t, fileName: file.name, invalidRowIndexes });
  }
  function onDrop(e: DragEvent) { e.preventDefault(); setOver(false); void handle(e.dataTransfer.files[0]); }

  return (
    <div>
      <button
        type="button" aria-label={label}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
        className={cn("flex w-full flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
          over ? "border-accent bg-accent/5" : "border-border bg-card hover:bg-surface2")}
      >
        <FileUp size={20} className="text-muted" aria-hidden />
        <span className="text-sm font-medium">{info ? info.name : "Drop your CSV here, or click to choose"}</span>
        <span className="text-xs text-muted">Your file is read in your browser first. Emails and phone numbers are scrambled (hashed) before they are sent to the ad platform, and we never keep them.</span>
      </button>
      <input ref={input} type="file" accept=".csv,.txt,text/csv" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void handle(e.target.files?.[0]); e.target.value = ""; }} />
      <div aria-live="polite" className="mt-2 text-sm">
        {err && <p role="alert" className="text-danger">{err}</p>}
        {info && !err && (
          <p>
            <span className="font-medium">{formatNumberIndian(info.total)}</span> rows found
            {info.invalid > 0
              ? <span className="text-warning">, {formatNumberIndian(info.invalid)} cannot be used and will be skipped</span>
              : <span className="text-success">, all look usable</span>}.
          </p>
        )}
      </div>
    </div>
  );
}
