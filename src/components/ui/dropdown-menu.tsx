"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Simple menu: trigger button + popover list. Arrow keys, Esc, outside click. */
export function DropdownMenu({ trigger, label, children, align = "right", className }: { trigger: ReactNode; label: string; children: ReactNode; align?: "left" | "right"; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { setOpen(false); root.current?.querySelector<HTMLElement>("button")?.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    if (!els.length) return;
    e.preventDefault();
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[(i + (e.key === "ArrowDown" ? 1 : -1) + els.length) % els.length].focus();
  }
  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={onKey}>
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="rounded-lg transition-colors hover:bg-surface2">
        {trigger}
      </button>
      {open && (
        <div role="menu" aria-label={label} onClick={() => setOpen(false)} className={cn("absolute top-full z-50 mt-1.5 min-w-[13rem] animate-fade-in rounded-xl border border-border bg-card p-1 shadow-lg", align === "right" ? "right-0" : "left-0")}>
          {children}
        </div>
      )}
    </div>
  );
}

const itemCls = "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-fg transition-colors hover:bg-surface2 focus:bg-surface2 focus:outline-none";

export function MenuItem({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) {
  if (href) return <Link role="menuitem" href={href} className={itemCls}>{children}</Link>;
  return <button type="button" role="menuitem" onClick={onClick} className={itemCls}>{children}</button>;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 py-1.5 text-xs font-medium text-muted">{children}</div>;
}
export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}
