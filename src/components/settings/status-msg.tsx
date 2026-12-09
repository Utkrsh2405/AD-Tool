"use client";
import { cn } from "@/lib/utils";

export interface Msg {
  ok: boolean;
  text: string;
}

/** Inline, screen-reader-announced result message. */
export function StatusMsg({ msg, className }: { msg: Msg | null; className?: string }) {
  return (
    <p
      aria-live="polite"
      role="status"
      className={cn("min-h-5 text-sm", msg ? (msg.ok ? "text-success" : "text-danger") : "", className)}
    >
      {msg?.text ?? ""}
    </p>
  );
}

export const selectClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
