"use client";
import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Chips input. Enter/comma adds; pasting many lines or comma-separated values adds them all. */
export function TagInput({ value, onChange, label, placeholder, max, maxLength, validate, id, className, showLabel }: {
  value: string[]; onChange: (v: string[]) => void; label: string; placeholder?: string;
  max?: number; maxLength?: number; validate?: (s: string) => string | null; id?: string; className?: string;
  /** Show the label as visible text above the box (default off: the label is only the accessible name). */
  showLabel?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const inputId = id ?? (showLabel ? `tag-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}` : undefined);

  function addMany(raw: string[]) {
    const next = [...value];
    let problem: string | null = null;
    for (const r of raw.map((s) => s.trim()).filter(Boolean)) {
      if (next.some((x) => x.toLowerCase() === r.toLowerCase())) continue;
      if (maxLength && r.length > maxLength) { problem = `"${r.slice(0, 20)}..." is longer than ${maxLength} characters.`; continue; }
      const v = validate?.(r);
      if (v) { problem = v; continue; }
      if (max && next.length >= max) { problem = `You can add up to ${max}.`; break; }
      next.push(r);
    }
    setErr(problem);
    if (next.length !== value.length) onChange(next);
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addMany([draft]); setDraft(""); }
    else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
  }
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const t = e.clipboardData.getData("text");
    if (/[\n,\t]/.test(t)) { e.preventDefault(); addMany(t.split(/[\n,\t]+/)); }
  }
  return (
    <div className={className}>
      {showLabel && <label htmlFor={inputId} className="mb-1 block text-sm font-medium">{label}</label>}
      <div onClick={() => ref.current?.focus()} className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1.5 focus-within:border-accent focus-within:ring-2 focus-within:ring-ring/25">
        {value.map((t) => (
          <span key={t} className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface2 px-2 py-0.5 text-sm">
            <span className="truncate">{t}</span>
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="rounded text-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><X size={12} /></button>
          </span>
        ))}
        <input
          ref={ref} id={inputId} aria-label={showLabel ? undefined : label} value={draft} placeholder={value.length ? "" : placeholder}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onPaste={onPaste}
          onBlur={() => { if (draft.trim()) { addMany([draft]); setDraft(""); } }}
          className="min-w-[8ch] flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted"
        />
      </div>
      <p className={cn("mt-1 text-xs", err ? "text-danger" : "text-muted")} role={err ? "alert" : undefined}>
        {err ?? `Press Enter or comma to add. You can paste a whole list.${max ? ` ${value.length}/${max}` : ""}`}
      </p>
    </div>
  );
}
