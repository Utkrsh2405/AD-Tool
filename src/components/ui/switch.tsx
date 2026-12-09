"use client";
import { cn } from "@/lib/utils";

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-50",
        checked ? "border-accent bg-accent" : "border-muted/60 bg-surface2",
      )}
    >
      <span className={cn("h-4 w-4 rounded-full bg-card shadow-sm ring-1 ring-muted/40 transition-transform duration-150", checked ? "translate-x-[17px]" : "translate-x-0.5")} />
    </button>
  );
}
