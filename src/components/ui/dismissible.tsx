"use client";
import { useState, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dismissible({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm">
      <div>{children}</div>
      <button aria-label="Dismiss" onClick={() => setOpen(false)} className="rounded text-muted transition-colors hover:text-fg">
        <X size={14} />
      </button>
    </div>
  );
}
