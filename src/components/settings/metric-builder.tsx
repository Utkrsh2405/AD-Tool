"use client";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { Calculator, Copy, Pencil, Pin, PinOff, Sparkles, Trash2 } from "lucide-react";
import { FormulaEditor, type VarGroup } from "@/components/formula-editor";
import { formatInr, formatNumberIndian } from "@/lib/format";
import {
  deleteCustomMetricAction,
  duplicateCustomMetricAction,
  previewCustomMetricAction,
  saveCustomMetricAction,
  togglePinAction,
} from "@/server/settings/custom-metrics";
import { slugify } from "@/lib/slug";
import { TEMPLATES } from "./metric-templates";

export interface SavedMetric {
  id: string;
  key: string;
  label: string;
  formula: string;
  format: string;
  description: string | null;
  variables: Record<string, number>;
  isPinned: boolean;
}
interface Draft {
  id?: string;
  label: string;
  key: string;
  keyTouched: boolean;
  format: string;
  formula: string;
  consts: { name: string; value: string }[];
}
const EMPTY: Draft = { label: "", key: "", keyTouched: false, format: "number", formula: "", consts: [] };

function fmt(v: number | null, format: string): string {
  if (v == null) return "Not enough data";
  if (format === "inr") return formatInr(v, { compact: true });
  if (format === "percent") return `${formatNumberIndian(v * 100, 1)}%`;
  if (format === "multiplier") return `${formatNumberIndian(v, 2)}x`;
  return formatNumberIndian(v, 2);
}

function toDraft(m: SavedMetric): Draft {
  return {
    id: m.id,
    label: m.label,
    key: m.key,
    keyTouched: true,
    format: m.format,
    formula: m.formula,
    consts: Object.entries(m.variables).map(([name, v]) => ({ name, value: String(v) })),
  };
}

export function MetricBuilder({ saved, groups, canEdit }: { saved: SavedMetric[]; groups: VarGroup[]; canEdit: boolean }) {
  const [list, setList] = useState(saved);
  const [d, setD] = useState<Draft>(EMPTY);
  const [pending, start] = useTransition();
  const [del, setDel] = useState<SavedMetric | null>(null);
  const [preview, setPreview] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => setList(saved), [saved]);

  const constants: Record<string, number> = {};
  for (const c of d.consts) if (c.name && c.value.trim() !== "" && Number.isFinite(Number(c.value))) constants[c.name] = Number(c.value);
  const constKey = JSON.stringify(constants);

  // Debounced live preview (server runs compile + getOverview for the last 30 days).
  useEffect(() => {
    if (!d.formula.trim()) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await previewCustomMetricAction({ formula: d.formula, variables: JSON.parse(constKey) as Record<string, number> });
      if (!cancelled) setPreview(r.ok ? { ok: true, text: fmt(r.value, d.format) } : { ok: false, text: r.message });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [d.formula, d.format, constKey]);

  const act = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) { toast.success(r.message || "Done."); after?.(); } else toast.error(r.message);
    });

  const save = () =>
    act(
      () => saveCustomMetricAction({ id: d.id, key: d.key, label: d.label, formula: d.formula, format: d.format, variables: constants }),
      () => {
        // Optimistic local update; the page revalidates for the authoritative list.
        const row: SavedMetric = { id: d.id ?? `new-${d.key}`, key: d.key, label: d.label, formula: d.formula, format: d.format, description: null, variables: constants, isPinned: list.find((x) => x.id === d.id)?.isPinned ?? false };
        setList((l) => (d.id ? l.map((x) => (x.id === d.id ? row : x)) : [...l, row]));
        if (!d.id) setD(EMPTY);
      },
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-3">
        <h2 className="text-sm font-semibold">Saved metrics</h2>
        {list.length === 0 && <EmptyState icon={Calculator} title="Nothing saved yet" description="Pick a template on the right to build your first metric." className="py-8" />}
        <ul className="space-y-2">
          {list.map((m) => (
            <li key={m.id} className={`rounded-xl border bg-card p-3 transition-colors ${d.id === m.id ? "border-accent" : "border-border"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.label}</p>
                  <p className="truncate font-mono text-xs text-muted">{m.key}</p>
                </div>
                {m.isPinned && <Badge tone="success">On dashboard</Badge>}
              </div>
              {canEdit && (
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setD(toDraft(m))}><Pencil size={12} />Edit</Button>
                  <Button variant="ghost" className="!px-2 !py-1 text-xs" disabled={pending}
                    onClick={() => act(() => togglePinAction(m.id, !m.isPinned), () => setList((l) => l.map((x) => (x.id === m.id ? { ...x, isPinned: !m.isPinned } : x))))}>
                    {m.isPinned ? <PinOff size={12} /> : <Pin size={12} />}{m.isPinned ? "Unpin" : "Pin"}
                  </Button>
                  <Button variant="ghost" className="!px-2 !py-1 text-xs" disabled={pending} onClick={() => act(() => duplicateCustomMetricAction(m.id))}><Copy size={12} />Copy</Button>
                  <Button variant="ghost" className="!px-2 !py-1 text-xs text-danger" disabled={pending} onClick={() => setDel(m)}><Trash2 size={12} />Delete</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </aside>

      <Card className="space-y-4">
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted"><Sparkles size={12} />Start from a template</p>
          <div className="flex flex-wrap gap-2">
            {TEMPLATES.map((t) => (
              <Button key={t.key} variant="secondary" className="!px-2.5 !py-1 text-xs" title={t.hint}
                onClick={() => setD({ label: t.name, key: t.key, keyTouched: true, format: t.format, formula: t.formula, consts: Object.entries(t.variables).map(([name, v]) => ({ name, value: String(v) })) })}>
                {t.name}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm sm:col-span-2">
            <span className="text-muted">Name</span>
            <Input value={d.label} maxLength={80} onChange={(e) => setD((s) => ({ ...s, label: e.target.value, key: s.keyTouched ? s.key : slugify(e.target.value) }))} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted">Key (used in formulas)</span>
            <Input className="font-mono" value={d.key} maxLength={40} disabled={!!d.id} onChange={(e) => setD((s) => ({ ...s, key: e.target.value, keyTouched: true }))} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted">Show as</span>
            <Select value={d.format} onChange={(e) => setD((s) => ({ ...s, format: e.target.value }))}>
              <option value="number">Number</option>
              <option value="inr">Rupees</option>
              <option value="percent">Percent</option>
              <option value="multiplier">Multiplier (x)</option>
            </Select>
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm text-muted">Constants (your own fixed numbers, like gross_margin = 0.55)</legend>
          {d.consts.map((c, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label="Constant name" className="font-mono" placeholder="gross_margin" value={c.name}
                onChange={(e) => setD((s) => ({ ...s, consts: s.consts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
              <Input aria-label="Constant value" inputMode="decimal" placeholder="0.55" value={c.value}
                onChange={(e) => setD((s) => ({ ...s, consts: s.consts.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) }))} />
              <Button variant="ghost" aria-label="Remove constant" onClick={() => setD((s) => ({ ...s, consts: s.consts.filter((_, j) => j !== i) }))}>×</Button>
            </div>
          ))}
          <Button variant="secondary" className="!py-1 text-xs" onClick={() => setD((s) => ({ ...s, consts: [...s.consts, { name: "", value: "" }] }))}>Add constant</Button>
        </fieldset>

        <FormulaEditor value={d.formula} onChange={(formula) => setD((s) => ({ ...s, formula }))} groups={groups} constantNames={Object.keys(constants)} />

        <div className="rounded-xl border border-border bg-surface2 p-4" aria-live="polite">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Live preview, last 30 days</p>
          <p className={preview && !preview.ok ? "mt-1 text-sm text-danger" : "mt-1 text-2xl font-semibold tracking-tight"}>{preview ? preview.text : <span className="text-base font-normal text-muted">Type a formula to see the number</span>}</p>
        </div>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={pending || !d.label.trim() || !d.key || !d.formula.trim()} onClick={save}>
              {pending ? "Saving…" : d.id ? "Save changes" : "Save metric"}
            </Button>
            {d.id && <Button variant="ghost" onClick={() => setD(EMPTY)}>New metric</Button>}
          </div>
        ) : (
          <p className="text-sm text-muted">You can try formulas, but saving needs the analyst role or above.</p>
        )}
        <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Delete" title={`Delete "${del?.label ?? ""}"?`}
          description="It will disappear from your dashboard too. This cannot be undone."
          onConfirm={() => { const m = del; setDel(null); if (m) act(() => deleteCustomMetricAction(m.id), () => { setList((l) => l.filter((x) => x.id !== m.id)); if (d.id === m.id) setD(EMPTY); }); }} />
      </Card>
    </div>
  );
}
