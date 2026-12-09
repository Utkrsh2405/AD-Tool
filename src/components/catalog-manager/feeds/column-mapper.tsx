"use client";
import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { INTERNAL_ATTRIBUTES, suggestColumnMap } from "@/lib/feeds/schema";
import { saveMapping } from "@/server/feeds/actions";

/** Step "Map columns": raw feed column -> AdPilot attribute. Auto-suggest fills what it can recognise. */
export function ColumnMapper({
  feedId, columns, sample, initial, canEdit, onSaved,
}: { feedId: string; columns: string[]; sample: Record<string, string>[]; initial: Record<string, string>; canEdit: boolean; onSaved?: (m: Record<string, string>) => void }) {
  const [map, setMap] = useState<Record<string, string>>(() => (Object.keys(initial).length ? initial : suggestColumnMap(columns)));
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(Object.keys(initial).length === 0);
  const set = (attr: string, col: string) => { setMap((m) => { const n = { ...m }; if (col) n[attr] = col; else delete n[attr]; return n; }); setDirty(true); };
  const unused = columns.filter((c) => !Object.values(map).includes(c));
  const save = () => start(async () => {
    const r = await saveMapping(feedId, "SOURCE", map);
    if (r.ok) { toast.success("Column mapping saved."); setDirty(false); onSaved?.(map); } else toast.error(r.error);
  });
  if (columns.length === 0) return <p className="text-sm text-muted">Pull the feed first (step 1) so we can see its columns.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Tell us which column in your file holds each detail. We matched the ones we recognised.</p>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!canEdit} onClick={() => { setMap(suggestColumnMap(columns)); setDirty(true); }}><Sparkles size={14} /> Auto-suggest</Button>
          <Button disabled={!canEdit || pending || !dirty} onClick={save}>{pending ? "Saving..." : "Save mapping"}</Button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">Map feed columns to AdPilot attributes</caption>
          <thead className="bg-surface2 text-xs text-muted">
            <tr><th scope="col" className="px-3 py-2 font-medium">AdPilot attribute</th><th scope="col" className="px-3 py-2 font-medium">Your column</th><th scope="col" className="px-3 py-2 font-medium">Example value</th></tr>
          </thead>
          <tbody>
            {INTERNAL_ATTRIBUTES.map((a) => {
              const col = map[a.key] ?? "";
              return (
                <tr key={a.key} className="border-t border-border">
                  <td className="px-3 py-2"><div className="font-medium">{a.label}</div><div className="text-xs text-muted">{a.hint}</div></td>
                  <td className="px-3 py-2">
                    <Select aria-label={`Column for ${a.label}`} value={col} disabled={!canEdit} onChange={(e) => set(a.key, e.target.value)}>
                      <option value="">Not mapped</option>
                      {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                    </Select>
                  </td>
                  <td className="max-w-[14rem] truncate px-3 py-2 text-muted" title={col ? sample[0]?.[col] : ""}>{col ? sample[0]?.[col] || "-" : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {unused.length > 0 && <p className="text-xs text-muted">Columns not used: {unused.slice(0, 12).join(", ")}{unused.length > 12 ? ` and ${unused.length - 12} more` : ""}. You can still use them in filters and rules.</p>}
    </div>
  );
}
