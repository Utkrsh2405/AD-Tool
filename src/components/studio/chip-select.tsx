"use client";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ChipOption<T extends string> { value: T; label: string; hint?: string }

/** Pick one (single) or several (multiple) from a short list, shown as toggle chips. */
export function ChipSelect<T extends string>({ options, value, onChange, label, multiple }: {
  options: ChipOption<T>[]; label: string; multiple?: boolean;
  value: T[]; onChange: (v: T[]) => void;
}) {
  function toggle(v: T) {
    if (multiple) onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
    else onChange([v]);
  }
  return (
    <div role={multiple ? "group" : "radiogroup"} aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value} type="button" role={multiple ? "checkbox" : "radio"} aria-checked={on} title={o.hint}
            onClick={() => toggle(o.value)}
            className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
              on ? "border-accent bg-accent/10 text-fg" : "border-border bg-card text-muted hover:bg-surface2 hover:text-fg")}
          >
            {on && <Check size={13} aria-hidden />}{o.label}
          </button>
        );
      })}
    </div>
  );
}
