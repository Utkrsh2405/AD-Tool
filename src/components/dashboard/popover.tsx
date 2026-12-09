"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Small click-to-open panel (not a menu): closes on Esc or outside click and returns focus to the trigger. */
export function Popover({ trigger, label, children, align = "left", panelClass, active }: {
  trigger: ReactNode; label: string; children: (close: () => void) => ReactNode; align?: "left" | "right"; panelClass?: string; active?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm font-medium shadow-sm transition-colors hover:bg-surface2",
          active ? "border-accent/50" : "border-border",
        )}
      >
        {trigger}
      </button>
      {open && (
        <div role="dialog" aria-label={label} className={cn("absolute top-full z-50 mt-1.5 w-[min(22rem,calc(100vw-2rem))] animate-fade-in rounded-xl border border-border bg-card p-3 shadow-lg", align === "right" ? "right-0" : "left-0", panelClass)}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
