import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const styles: Record<Variant, string> = {
  primary: "bg-accent text-accentFg shadow-sm hover:opacity-90 active:opacity-100",
  secondary: "border border-border bg-card text-fg shadow-sm hover:bg-surface2",
  ghost: "text-muted hover:text-fg hover:bg-surface2",
  danger: "border border-danger/40 text-danger hover:bg-danger/10",
};
const base =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function buttonClass(variant: Variant = "primary", className?: string) {
  return cn(base, styles[variant], className);
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}
export function Button({ variant = "primary", className, ...p }: ButtonProps) {
  return <button className={buttonClass(variant, className)} {...p} />;
}
