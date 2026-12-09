"use client";
import type { ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { fieldClass } from "@/components/ui/input";

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {error ? <span role="alert" className="mt-1 block text-xs text-danger">{error}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function PasswordInput({ value, onChange, label, autoComplete = "new-password", invalid }: { value: string; onChange: (v: string) => void; label: string; autoComplete?: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        aria-label={label}
        aria-invalid={invalid || undefined}
        className={cn(fieldClass, "pr-10")}
      />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? `Hide ${label}` : `Show ${label}`} className="absolute inset-y-0 right-0 px-3 text-muted hover:text-fg">
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </span>
  );
}

/** Light client-side meter; the server does the real check. */
export function strength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: "" };
  if (pw.length < 10) return { score: pw.length < 6 ? 0 : 1, label: `${10 - pw.length} more characters needed` };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  let s = 1;
  if (pw.length >= 12 && classes >= 2) s = 2;
  if (pw.length >= 14 && classes >= 2) s = 3;
  if (pw.length >= 18 || (pw.length >= 14 && classes >= 3)) s = 4;
  return { score: s as 1 | 2 | 3 | 4, label: ["Too weak", "Weak", "Okay", "Good", "Strong"][s] };
}

export function Meter({ pw }: { pw: string }) {
  const { score, label } = strength(pw);
  const tone = score <= 1 ? "bg-danger" : score === 2 ? "bg-warning" : "bg-success";
  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i <= score ? tone : "bg-surface2")} />)}
      </div>
      <p className="mt-1 text-xs text-muted">{pw ? `Strength: ${label}` : "At least 10 characters. A short sentence works well."}</p>
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5", className)}>{children}</div>;
}
