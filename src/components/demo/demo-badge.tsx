import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Small pill that marks screens or rows that show sample data. */
export function DemoBadge({ className }: { className?: string }) {
  return (
    <span
      title="This is sample data. No real ad account is affected."
      className={cn("inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning", className)}
    >
      <FlaskConical className="h-3 w-3" aria-hidden /> Demo
    </span>
  );
}

/** Marks AI output that is a built-in sample (no AI key configured), never real AI. */
export function SampleBadge({ className }: { className?: string }) {
  return (
    <span
      title="Sample output. Add an AI key to get real AI results."
      className={cn("inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning", className)}
    >
      <FlaskConical className="h-3 w-3" aria-hidden /> Sample
    </span>
  );
}
