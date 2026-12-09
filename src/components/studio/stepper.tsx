"use client";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepItem { id: string; label: string; complete?: boolean; error?: boolean }

/** Side-nav (desktop) / horizontal chips (mobile) linking to SectionCard anchors, with completeness ticks. */
export function StudioStepper({ steps, activeId, className }: { steps: StepItem[]; activeId?: string; className?: string }) {
  const done = steps.filter((s) => s.complete).length;
  return (
    <nav aria-label="Builder sections" className={cn("lg:sticky lg:top-20", className)}>
      <p className="mb-2 hidden text-xs text-muted lg:block">{done} of {steps.length} sections ready</p>
      <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        {steps.map((s, i) => (
          <li key={s.id} className="shrink-0">
            <a href={`#${s.id}`} aria-current={activeId === s.id ? "step" : undefined}
              className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                activeId === s.id ? "bg-surface2 font-medium text-fg" : "text-muted")}>
              <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold",
                s.error ? "bg-danger/15 text-danger" : s.complete ? "bg-success/15 text-success" : "bg-surface2 text-muted")}>
                {s.complete ? <Check size={11} aria-label="Done" /> : i + 1}
              </span>
              <span className="whitespace-nowrap">{s.label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
