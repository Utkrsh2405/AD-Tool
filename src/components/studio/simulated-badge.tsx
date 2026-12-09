import { FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Shown wherever a demo-account result was simulated locally (nothing reached the real platform). */
export function SimulatedBadge({ className }: { className?: string }) {
  return (
    <Badge tone="warning" className={`!text-fg ${className ?? ""}`} title="Demo account: this was saved here only. Nothing was sent to Meta or Google.">
      <FlaskConical size={11} className="mr-1 text-warning" aria-hidden /> Simulated
    </Badge>
  );
}
