import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "success" | "warning" | "danger" | "beta" | "soon" | "locked";
const tones: Record<Tone, string> = {
  neutral: "bg-surface2 text-muted border border-border",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
  beta: "bg-accent/10 text-accent",
  soon: "bg-surface2 text-muted border border-border",
  locked: "bg-warning/10 text-warning border border-warning/30",
};

export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)} {...p} />;
}

/** Friendly label + tone for a ConnectionStatus. */
export function statusBadge(status: string): { tone: Tone; label: string } {
  switch (status) {
    case "ACTIVE": return { tone: "success", label: "Connected" };
    case "PENDING": return { tone: "neutral", label: "Setting up" };
    case "NEEDS_REAUTH": return { tone: "warning", label: "Needs reconnect" };
    case "REVOKED": return { tone: "danger", label: "Access removed" };
    default: return { tone: "danger", label: "Problem" };
  }
}
