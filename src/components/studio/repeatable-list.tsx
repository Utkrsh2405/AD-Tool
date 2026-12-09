"use client";
import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Add/remove rows of a sub-form (sitelinks, keyword groups, schedules...). */
export function RepeatableList<T extends object>({ items, onChange, makeItem, renderItem, itemLabel, addLabel, min = 0, max }: {
  items: T[]; onChange: (items: T[]) => void; makeItem: () => T;
  renderItem: (item: T, index: number, update: (patch: Partial<T>) => void) => ReactNode;
  itemLabel: string; addLabel?: string; min?: number; max?: number;
}) {
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="rounded-lg border border-border bg-surface2/40 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">{itemLabel} {i + 1}</span>
            {items.length > min && (
              <button type="button" aria-label={`Remove ${itemLabel} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}
                className="rounded p-1 text-muted hover:bg-surface2 hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><Trash2 size={14} /></button>
            )}
          </div>
          {renderItem(it, i, (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))))}
        </div>
      ))}
      {(max === undefined || items.length < max) && (
        <Button type="button" variant="secondary" onClick={() => onChange([...items, makeItem()])}><Plus size={14} aria-hidden /> {addLabel ?? `Add ${itemLabel.toLowerCase()}`}</Button>
      )}
    </div>
  );
}
