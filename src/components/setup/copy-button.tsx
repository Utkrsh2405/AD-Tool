"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "@/components/ui/toast";

/** Inline code chip with a copy button. */
export function CopyChip({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      toast.success(`Copied ${label ?? "to clipboard"}`);
      setTimeout(() => setDone(false), 1500);
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface2 py-0.5 pl-2 pr-1 align-middle">
      <code className="truncate font-mono text-xs">{value}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label ?? value}`}
        className="rounded p-1 text-muted transition-colors hover:bg-border/60 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {done ? <Check size={13} className="text-success" /> : <Copy size={13} />}
      </button>
    </span>
  );
}
