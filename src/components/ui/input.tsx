import * as React from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-fg placeholder:text-muted transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25 disabled:opacity-60";

export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldClass, className)} {...p} />;
}
