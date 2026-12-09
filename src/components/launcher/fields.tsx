"use client";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { fieldClass } from "@/components/ui/input";
import { useWizard } from "./wizard-context";
import { errorFor } from "./state";

const inputCls = fieldClass;

export function Field({ label, hint, path, children, className }: { label: string; hint?: ReactNode; path?: string; children: ReactNode; className?: string }) {
  const { state } = useWizard();
  const err = path ? errorFor(state.errors, path) : undefined;
  return (
    <div className={cn("space-y-1", className)}>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{label}</span>
        {children}
      </label>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
      {err && <span role="alert" className="block text-xs text-danger">{err}</span>}
    </div>
  );
}

export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(inputCls, className)} {...p} />;
}

export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(inputCls, className)} {...p} />;
}

export function Counter({ value, max }: { value: string; max: number }) {
  const n = value.length;
  return <span className={cn("text-xs tabular-nums", n > max ? "text-danger" : "text-muted")}>{n}/{max}</span>;
}

/** Radio cards: plain-English choices with a one-line explanation. */
export function Choice<T extends string>({ value, onChange, options, name }: {
  value: T; onChange: (v: T) => void; name: string;
  options: { value: T; title: string; desc: string }[];
}) {
  return (
    <div
      role="radiogroup" aria-label={name} className="grid gap-2 sm:grid-cols-2"
      onKeyDown={(e) => {
        const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        const i = Math.max(0, options.findIndex((o) => o.value === value));
        const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
        const next = options[(i + step + options.length) % options.length]!;
        onChange(next.value);
        const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]");
        btns[(i + step + options.length) % options.length]?.focus();
      }}
    >
      {options.map((o, idx) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={value === o.value}
          tabIndex={value === o.value || (!options.some((x) => x.value === value) && idx === 0) ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cn("rounded-lg border p-3 text-left text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            value === o.value ? "border-accent bg-accent/5" : "border-border hover:bg-surface2")}
        >
          <span className="block font-medium">{o.title}</span>
          <span className="block text-xs text-muted">{o.desc}</span>
        </button>
      ))}
    </div>
  );
}

export function Section({ title, help, children }: { title: string; help?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {help && <p className="text-xs text-muted">{help}</p>}
      </div>
      {children}
    </section>
  );
}

/** Editor for a list of short strings with live character counters. */
export function TextListEditor({ label, hint, items, onChange, max, min, limit, rows = 1, path }: {
  label: string; hint?: string; items: string[]; onChange: (v: string[]) => void;
  max: number; min: number; limit: number; rows?: number; path?: string;
}) {
  const { state } = useWizard();
  const err = path ? errorFor(state.errors, path) : undefined;
  const set = (i: number, v: string) => onChange(items.map((x, j) => (j === i ? v : x)));
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted">{items.filter(Boolean).length} added, need at least {min}</span>
      </div>
      {items.map((t, i) => (
        <div key={i} className="flex items-start gap-2">
          {rows > 1 ? (
            <Textarea rows={rows} value={t} aria-label={`${label} ${i + 1}`} onChange={(e) => set(i, e.target.value)} />
          ) : (
            <input className={inputCls} value={t} aria-label={`${label} ${i + 1}`} onChange={(e) => set(i, e.target.value)} />
          )}
          <span className="w-12 shrink-0 pt-2 text-right"><Counter value={t} max={limit} /></span>
          <button type="button" aria-label={`Remove ${label} ${i + 1}`} className="px-1 pt-1.5 text-muted hover:text-danger disabled:opacity-30"
            disabled={items.length <= 1} onClick={() => onChange(items.filter((_, j) => j !== i))}>x</button>
        </div>
      ))}
      {items.length < max && (
        <button type="button" className="text-xs text-accent hover:underline" onClick={() => onChange([...items, ""])}>+ Add another</button>
      )}
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {err && <p role="alert" className="text-xs text-danger">{err}</p>}
    </div>
  );
}
