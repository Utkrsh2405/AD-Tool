"use client";
import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { CMP_LABELS, NO_VALUE_CMPS, describeCond, isGroup, type Cmp, type Cond, type CondGroup } from "@/lib/feeds/rules";

const MAX_RULES = 12;

/** Flat condition editor: "match ALL/ANY of these". Nested groups from older saves are shown read-only and can be removed. */
export function ConditionBuilder({
  value, onChange, fields, disabled, label,
}: { value: CondGroup; onChange: (g: CondGroup) => void; fields: string[]; disabled?: boolean; label: string }) {
  const listId = useId();
  const set = (rules: CondGroup["rules"]) => onChange({ ...value, rules });
  const replace = (i: number, c: Cond) => set(value.rules.map((r, j) => (j === i ? c : r)));
  const add = () => set([...value.rules, { field: fields[0] ?? "", cmp: "contains", value: "" }]);
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <datalist id={listId}>{fields.map((f) => <option key={f} value={f} />)}</datalist>
      {value.rules.length > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted">Match</span>
          <Select aria-label="Match all or any" className="w-28" value={value.op} disabled={disabled} onChange={(e) => onChange({ ...value, op: e.target.value as "AND" | "OR" })}>
            <option value="AND">all</option>
            <option value="OR">any</option>
          </Select>
          <span className="text-muted">of these</span>
        </div>
      )}
      {value.rules.length === 0 && <p className="text-sm text-muted">No conditions yet. Without conditions this applies to every product.</p>}
      {value.rules.map((r, i) =>
        isGroup(r) ? (
          <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface2 px-3 py-2 text-sm">
            <span className="min-w-0 break-words">{describeCond(r, false)}</span>
            <Button variant="ghost" aria-label="Remove this condition group" disabled={disabled} onClick={() => set(value.rules.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
          </div>
        ) : (
          <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Input aria-label={`Condition ${i + 1} field`} list={listId} placeholder="Field, e.g. product_type" value={r.field} disabled={disabled} onChange={(e) => replace(i, { ...r, field: e.target.value })} />
            <Select aria-label={`Condition ${i + 1} comparison`} value={r.cmp} disabled={disabled} onChange={(e) => replace(i, { ...r, cmp: e.target.value as Cmp })}>
              {(Object.keys(CMP_LABELS) as Cmp[]).map((c) => <option key={c} value={c}>{CMP_LABELS[c]}</option>)}
            </Select>
            <Input aria-label={`Condition ${i + 1} value`} placeholder={r.cmp === "matches" ? "Pattern, e.g. ^kurta" : "Value"} value={NO_VALUE_CMPS.includes(r.cmp) ? "" : r.value ?? ""} disabled={disabled || NO_VALUE_CMPS.includes(r.cmp)} onChange={(e) => replace(i, { ...r, value: e.target.value })} />
            <Button variant="ghost" aria-label={`Remove condition ${i + 1}`} disabled={disabled} onClick={() => set(value.rules.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
          </div>
        ),
      )}
      <Button variant="secondary" onClick={add} disabled={disabled || value.rules.length >= MAX_RULES}><Plus size={14} /> Add condition</Button>
    </div>
  );
}
