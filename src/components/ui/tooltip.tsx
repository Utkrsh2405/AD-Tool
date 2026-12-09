import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** CSS-only tooltip: shows on hover and keyboard focus of the wrapped element. */
export function Tooltip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("group/tt relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-max max-w-[16rem] -translate-x-1/2 rounded-md bg-fg px-2 py-1 text-xs font-normal text-bg opacity-0 shadow-md transition-opacity duration-150 group-focus-within/tt:opacity-100 group-hover/tt:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
