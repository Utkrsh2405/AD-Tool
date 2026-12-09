"use client";
import { useId, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Numbered, collapsible section of a long builder. `id` is the anchor used by StudioStepper. */
export function SectionCard({ id, number, title, description, complete, defaultOpen = true, children }: {
  id: string; number?: number; title: string; description?: ReactNode; complete?: boolean; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const body = useId();
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border border-border bg-card shadow-sm">
      <h2>
        <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}
          className="flex w-full items-center gap-3 rounded-xl p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:p-5">
          {number !== undefined && (
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", complete ? "bg-success/15 text-success" : "bg-surface2 text-muted")}>
              {complete ? <Check size={13} aria-label="Done" /> : number}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{title}</span>
            {description && <span className="mt-0.5 block text-xs font-normal text-muted">{description}</span>}
          </span>
          <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-muted transition-transform", open && "rotate-180")} />
        </button>
      </h2>
      <div id={body} hidden={!open} className="space-y-4 border-t border-border p-4 sm:p-5">{children}</div>
    </section>
  );
}
