import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Sticky "what will happen" recap. Rows are plain-English label/value pairs; footer holds the primary action. */
export function SummaryPanel({ title = "What will happen", rows, notes, footer, className }: {
  title?: string; rows: { label: string; value: ReactNode }[]; notes?: string[]; footer?: ReactNode; className?: string;
}) {
  return (
    <aside aria-label={title} className={cn("rounded-xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-20", className)}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <dl className="mt-3 space-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-3">
            <dt className="text-muted">{r.label}</dt>
            <dd className="text-right font-medium">{r.value}</dd>
          </div>
        ))}
      </dl>
      {notes && notes.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-border pt-3 text-xs text-muted">
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      {footer && <div className="mt-4 space-y-2">{footer}</div>}
    </aside>
  );
}
