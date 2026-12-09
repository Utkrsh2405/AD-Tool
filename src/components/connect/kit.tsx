"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, CheckCircle2, ChevronDown, Copy, ExternalLink, Eye, EyeOff, HelpCircle, Info, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/* ---------- progress persisted per platform ---------- */
export interface FlowProgress { step: number; done: number[]; values: Record<string, string> }
const EMPTY: FlowProgress = { step: 1, done: [], values: {} };

/** Remembers which step the user is on. Never store secrets in `values`. */
export function useFlowProgress(platform: string) {
  const key = `adpilot.connect.${platform}`;
  const [p, setP] = useState<FlowProgress>(EMPTY);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setP({ ...EMPTY, ...(JSON.parse(raw) as Partial<FlowProgress>) });
    } catch { /* storage unavailable */ }
  }, [key]);
  const save = useCallback((next: FlowProgress) => {
    setP(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
  }, [key]);
  const goTo = (step: number) => save({ ...p, step });
  const complete = (n: number, nextStep?: number) =>
    save({ ...p, done: p.done.includes(n) ? p.done : [...p.done, n], step: nextStep ?? n + 1 });
  const setValue = (k: string, v: string) => save({ ...p, values: { ...p.values, [k]: v } });
  const reset = () => { try { localStorage.removeItem(key); } catch { /* ignore */ } setP(EMPTY); };
  return { ...p, goTo, complete, setValue, reset, isDone: (n: number) => p.done.includes(n) };
}

/* ---------- layout ---------- */
export function FlowShell({ title, minutes, intro, children }: { title: string; minutes: number; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted">About {minutes} minute{minutes === 1 ? "" : "s"}{intro ? <> · {intro}</> : null}</p>
      </div>
      <ol className="space-y-2">{children}</ol>
    </div>
  );
}

export function Step({ n, title, time, done, active, summary, onEdit, children }: {
  n: number; title: string; time?: string; done?: boolean; active?: boolean; summary?: ReactNode; onEdit?: () => void; children?: ReactNode;
}) {
  return (
    <li className={cn("rounded-xl border bg-card transition-colors", active ? "border-accent/50 shadow-sm" : "border-border", done && !active && "border-success/30")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", done ? "bg-success/15 text-success" : active ? "bg-accent text-accentFg" : "bg-surface2 text-muted")}>
          {done ? <Check size={14} aria-label="Done" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <div className={cn("text-sm font-medium", !active && !done && "text-muted")}>{title}</div>
          {done && !active && summary && <div className="truncate text-xs text-muted">{summary}</div>}
        </div>
        {active && time && <span className="shrink-0 text-xs text-muted">{time}</span>}
        {done && !active && onEdit && <button type="button" onClick={onEdit} className="shrink-0 rounded px-1.5 text-xs font-medium text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">Edit</button>}
      </div>
      {active && children && <div className="space-y-3 border-t border-border px-4 pb-4 pt-3 text-sm">{children}</div>}
    </li>
  );
}

/* ---------- atoms ---------- */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [ok, setOk] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setOk(true);
      toast.success(`${label} copied`);
      setTimeout(() => setOk(false), 1500);
    } catch { toast.error("Could not copy. Select the text and copy it by hand."); }
  }
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted">{label}</div>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface2 py-1 pl-3 pr-1">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">{value}</code>
        <Button type="button" variant="ghost" onClick={copy} aria-label={`Copy ${label}`} className="px-2 py-1.5">
          {ok ? <Check size={14} className="text-success" /> : <Copy size={14} />}
        </Button>
      </div>
    </div>
  );
}

export function DeepLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-fg shadow-sm transition-colors hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      {children}<ExternalLink size={14} aria-hidden />
    </a>
  );
}

/** Password input with show toggle. Parent should clear its state after submit. */
export function SecretField({ label, value, onChange, placeholder, hint, disabled }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: ReactNode; disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <span className="flex items-center rounded-lg border border-border bg-card focus-within:outline focus-within:outline-2 focus-within:outline-ring">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          data-lpignore="true"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm outline-none"
        />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? `Hide ${label}` : `Show ${label}`} className="px-2.5 text-muted hover:text-fg">
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </span>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function CheckButton({ onClick, loading, disabled, children = "Check", variant = "primary" }: {
  onClick: () => void; loading?: boolean; disabled?: boolean; children?: ReactNode; variant?: "primary" | "secondary";
}) {
  return (
    <Button type="button" variant={variant} onClick={onClick} disabled={disabled || loading} aria-busy={loading}>
      {loading && <Loader2 size={14} className="animate-spin" aria-hidden />}
      {loading ? "Checking…" : children}
    </Button>
  );
}

export function ResultBanner({ kind, children, details }: { kind: "success" | "error" | "info"; children: ReactNode; details?: string }) {
  const Icon = kind === "success" ? CheckCircle2 : kind === "error" ? AlertCircle : Info;
  const tone = kind === "success" ? "border-success/40 bg-success/10 text-success" : kind === "error" ? "border-danger/40 bg-danger/10 text-danger" : "border-border bg-surface2 text-muted";
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2.5 text-sm", tone)}>
      <div className="flex items-start gap-2">
        <Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 text-fg">{children}</div>
      </div>
      {details && (
        <details className="mt-1.5 pl-6 text-xs text-muted">
          <summary className="cursor-pointer select-none">Technical details</summary>
          <p className="mt-1 break-words font-mono">{details}</p>
        </details>
      )}
    </div>
  );
}

export function StuckHelp({ items }: { items: { q: string; a: ReactNode }[] }) {
  return (
    <div className="rounded-xl border border-border bg-surface2/50">
      <div className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium"><HelpCircle size={15} className="text-accent" aria-hidden />Stuck?</div>
      <div className="divide-y divide-border border-t border-border">
        {items.map((it) => (
          <details key={it.q} className="group px-4 py-2 text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-muted hover:text-fg">
              {it.q}<ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="mt-1.5 text-muted">{it.a}</div>
          </details>
        ))}
      </div>
    </div>
  );
}

/** Dialog-based drawer: right side on desktop, full screen on mobile. */
export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-0 ml-auto h-full max-h-none w-full max-w-none bg-card p-0 text-fg shadow-xl backdrop:bg-black/40 sm:max-w-xl sm:border-l sm:border-border"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <span className="text-sm font-medium text-muted">{title}</span>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1.5 text-muted hover:bg-surface2 hover:text-fg"><X size={16} /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
