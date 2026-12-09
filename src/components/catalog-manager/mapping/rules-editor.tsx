"use client";
import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { ConditionBuilder } from "@/components/catalog-manager/feeds/condition-builder";
import { applyAttributeRules, describeCond, emptyGroup, type AttrRule } from "@/lib/feeds/rules";
import { ATTRIBUTE_KEYS, mapSourceRow, suggestColumnMap } from "@/lib/feeds/schema";
import { saveAttributeRules } from "@/server/feeds/actions";

/** Priority-ordered if/then rules that derive attribute values. The top rule has the highest priority. */
export function RulesEditor({
  feedId, initial, columns, sample, sourceMap, canEdit, onSaved,
}: { feedId: string; initial: AttrRule[]; columns: string[]; sample: Record<string, string>[]; sourceMap: Record<string, string>; canEdit: boolean; onSaved?: (r: AttrRule[]) => void }) {
  const [rules, setRules] = useState<AttrRule[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const fields = useMemo(() => [...new Set([...columns, ...ATTRIBUTE_KEYS])], [columns]);
  const map = Object.keys(sourceMap).length ? sourceMap : suggestColumnMap(columns);

  const edit = (i: number, patch: Partial<AttrRule>) => { setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r))); setDirty(true); };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rules.length) return;
    setRules((rs) => { const n = [...rs]; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
    setDirty(true);
  };
  const save = () => start(async () => {
    const r = await saveAttributeRules(feedId, rules.map((x, i) => ({ ...x, priority: i * 10 })));
    if (r.ok) { toast.success("Rules saved."); setDirty(false); onSaved?.(rules); } else toast.error(r.error);
  });

  // Live preview on the first sample rows (unsaved edits included). Pure evaluation in the browser.
  const preview = useMemo(() => {
    const ordered = rules.map((r, i) => ({ ...r, priority: i * 10 }));
    return sample.slice(0, 6).map((raw) => {
      const attrs = { ...raw, ...mapSourceRow(raw, map) };
      const out = applyAttributeRules(ordered, attrs);
      return { title: attrs.title || attrs.id || "(no title)", applied: out.applied };
    });
  }, [rules, sample, map]);
  const anyApplied = preview.some((p) => p.applied.length > 0);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Rules fill in details your file is missing. Example: if product type contains &quot;kurta&quot;, set gender to female. Rules run from the top. For each attribute the first matching rule wins. Use {"{column}"} in a value to copy another column.</p>
      {rules.length === 0 && <p className="rounded-lg bg-surface2 p-3 text-sm text-muted">No rules yet.</p>}
      {rules.map((r, i) => (
        <div key={i} className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-surface2 px-2 py-0.5 text-xs text-muted" aria-label={`Priority ${i + 1}`}>#{i + 1}</span>
            <Input aria-label={`Rule ${i + 1} name`} className="min-w-0 flex-1" value={r.name} maxLength={80} disabled={!canEdit} onChange={(e) => edit(i, { name: e.target.value })} />
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={r.isEnabled} disabled={!canEdit} onChange={(e) => edit(i, { isEnabled: e.target.checked })} /> On</label>
            <Button variant="ghost" aria-label={`Move rule ${i + 1} up`} disabled={!canEdit || i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></Button>
            <Button variant="ghost" aria-label={`Move rule ${i + 1} down`} disabled={!canEdit || i === rules.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></Button>
            <Button variant="ghost" aria-label={`Delete rule ${i + 1}`} disabled={!canEdit} onClick={() => { setRules((rs) => rs.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 size={14} /></Button>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">If</p>
            <ConditionBuilder label={`Rule ${i + 1} conditions`} value={r.condition} fields={fields} disabled={!canEdit} onChange={(c) => edit(i, { condition: c })} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Then set</span>
              <Input aria-label={`Rule ${i + 1} attribute`} list="rule-attrs" value={r.setAttribute} placeholder="e.g. gender" disabled={!canEdit} onChange={(e) => edit(i, { setAttribute: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} />
            </label>
            <label className="block text-sm"><span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">To</span>
              <Input aria-label={`Rule ${i + 1} value`} value={r.setValue} placeholder="e.g. female or {brand} - {title}" maxLength={500} disabled={!canEdit} onChange={(e) => edit(i, { setValue: e.target.value })} />
            </label>
          </div>
          {r.condition.rules.length > 0 && <p className="text-xs text-muted">If {describeCond(r.condition)}, set {r.setAttribute || "..."} to &quot;{r.setValue}&quot;.</p>}
        </div>
      ))}
      <datalist id="rule-attrs">{ATTRIBUTE_KEYS.map((a) => <option key={a} value={a} />)}</datalist>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!canEdit || rules.length >= 50} onClick={() => { setRules((rs) => [...rs, { name: `Rule ${rs.length + 1}`, priority: rs.length * 10, condition: emptyGroup(), setAttribute: "", setValue: "", isEnabled: true }]); setDirty(true); }}><Plus size={14} /> Add rule</Button>
        <Button disabled={!canEdit || pending || !dirty} onClick={save}>{pending ? "Saving..." : "Save rules"}</Button>
      </div>

      <div className="rounded-lg border border-border p-3">
        <h4 className="mb-2 text-sm font-medium">Preview on your first products</h4>
        {sample.length === 0 ? <p className="text-sm text-muted">Pull the feed to see a preview.</p> : (
          <ul className="space-y-1.5 text-sm">
            {preview.map((p, i) => (
              <li key={i} className="flex flex-wrap gap-x-2"><span className="max-w-[18rem] truncate font-medium">{p.title}</span>
                <span className="text-muted">{p.applied.length ? p.applied.map((a) => `${a.attribute} = "${a.value}" (${a.rule})`).join("; ") : "no rule applies"}</span></li>
            ))}
          </ul>
        )}
        {sample.length > 0 && !anyApplied && rules.length > 0 && <p className="mt-2 text-xs text-warning">None of the first products match a rule yet.</p>}
      </div>
    </div>
  );
}
