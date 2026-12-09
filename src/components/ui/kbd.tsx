import * as React from "react";
import { cn } from "@/lib/utils";

export function Kbd({ className, ...p }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn("inline-flex min-w-[1.25rem] items-center justify-center rounded border border-border bg-surface2 px-1 py-0.5 font-sans text-[11px] font-medium text-muted", className)}
      {...p}
    />
  );
}
