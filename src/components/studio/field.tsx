import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Label + one-line hint + error. Give the control id={htmlFor}. */
export function Field({ label, htmlFor, hint, error, optional, className, children }: {
  label: string; htmlFor: string; hint?: ReactNode; error?: string; optional?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium">
        {label}{optional && <span className="ml-1 font-normal text-muted">(optional)</span>}
      </label>
      {children}
      {hint && !error && <p id={`${htmlFor}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${htmlFor}-err`} role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
