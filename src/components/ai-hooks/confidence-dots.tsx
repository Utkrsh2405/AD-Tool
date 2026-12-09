import { cn } from "@/lib/utils";
import type { Confidence } from "@/lib/ai-hooks/confidence";

/** Three dots, filled by how much data is behind a row. The label is always written out so colour is never the only signal. */
export function ConfidenceDots({ c, className }: { c: Confidence; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)} title={`${c.label} (${c.dots} of 3 dots)`}>
      <span className="inline-flex gap-0.5" role="img" aria-label={`${c.label}: ${c.dots} of 3 dots filled`}>
        {[1, 2, 3].map((i) => (
          <span key={i} aria-hidden className={cn("h-2 w-2 rounded-full border", i <= c.dots ? "border-accent bg-accent" : "border-border bg-transparent")} />
        ))}
      </span>
      <span className="text-xs text-muted">{c.label}</span>
    </span>
  );
}
