"use client";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { previewStoplossRule, saveStoplossRule, type Preview } from "@/server/product-stoploss/actions";
import { METRIC_INFO, OP_LABEL, WINDOWS, type StoplossCond, type StoplossMetric, type StoplossOp } from "@/server/product-stoploss/pure";
import type { RuleView } from "@/server/product-stoploss/queries";
import { PreviewResult } from "./preview-result";

interface Draft { id?: string; name: string; exclude: StoplossCond[]; keep: StoplossCond[]; requireApproval: boolean }
const blank = (): Draft => ({ name: "", exclude: [{ metric: "roas", op: "lt", value: 1, windowDays: 7 }, { metric: "spend", op: "gte", value: 2000, windowDays: 7 }], keep: [], requireApproval: true });

function CondRow({ c, onChange, onRemove, label }: { c: StoplossCond; onChange: (c: StoplossCond) => void; onRemove: () => void; label: string }) {
  const info = METRIC_INFO[c.metric];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1.1fr_0.9fr_1fr_auto]" role="group" aria-label={label}>
      <Select aria-label={`${label}: measure`} value={c.metric} onChange={(e) => onChange({ ...c, metric: e.target.value as StoplossMetric })}>
        {(Object.keys(METRIC_INFO) as StoplossMetric[]).map((m) => <option key={m} value={m}>{METRIC_INFO[m].label}</option>)}
      </Select>
      <Select aria-label={`${label}: comparison`} value={c.op} onChange={(e) => onChange({ ...c, op: e.target.value as StoplossOp })}>
        {(Object.keys(OP_LABEL) as StoplossOp[]).map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
      </Select>
      <Input aria-label={`${label}: value`} type="number" inputMode="decimal" min={0} step="any" value={Number.isFinite(c.value) ? c.value : ""} onChange={(e) => onChange({ ...c, value: e.target.value === "" ? NaN : Number(e.target.value) })} />
      {info.windowed ? (
        <Select aria-label={`${label}: days`} value={c.windowDays} onChange={(e) => onChange({ ...c, windowDays: Number(e.target.value) })}>
          {WINDOWS.map((w) => <option key={w} value={w}>last {w} day{w > 1 ? "s" : ""}</option>)}
        </Select>
      ) : <span className="self-center text-xs text-muted">right now</span>}
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface2 hover:text-danger"><Trash2 size={16} aria-hidden /></button>
    </div>
  );
}

export function RuleDialog({ open, rule, canAdmin, onClose, onSaved }: { open: boolean; rule: RuleView | null; canAdmin: boolean; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(blank());
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prev, setPrev] = useState<Preview | null>(null);

  useEffect(() => {
    if (!open) return;
    setD(rule ? { id: rule.id, name: rule.name, exclude: rule.config.exclude, keep: rule.config.keep, requireApproval: rule.requireApproval } : blank());
    setConfirm(""); setErr(null); setPrev(null);
  }, [open, rule]);

  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setPrev(null); };
  const valid = (list: StoplossCond[]) => list.every((c) => Number.isFinite(c.value));

  async function preview() {
    setErr(null);
    if (!valid(d.exclude) || !valid(d.keep)) return setErr("Fill in every number first.");
    setBusy(true);
    const r = await previewStoplossRule({ exclude: d.exclude, keep: d.keep }).catch(() => null);
    setBusy(false);
    if (!r) return setErr("Could not check right now. Please try again.");
    if (!r.ok) return setErr(r.error);
    setPrev(r.preview);
  }
  async function save() {
    setErr(null);
    if (!valid(d.exclude) || !valid(d.keep)) return setErr("Fill in every number first.");
    setBusy(true);
    const r = await saveStoplossRule({ ...d, confirmText: confirm }).catch(() => null);
    setBusy(false);
    if (!r) return setErr("Could not save. Please try again.");
    if (!r.ok) return setErr(r.error);
    toast.success(d.id ? "Rule saved." : "Rule added. It is on and will ask before removing anything.");
    onSaved(); onClose();
  }

  const needConfirm = !d.requireApproval && rule?.requireApproval !== false;
  return (
    <Dialog open={open} onClose={onClose} title={rule ? "Edit stoploss rule" : "Add a stoploss rule"} description="Pick when a product should be taken out of your ads. Nothing changes until you approve it." className="max-w-2xl">
      <div className="max-h-[70vh] space-y-5 overflow-y-auto pr-1">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-fg">Rule name</span>
          <Input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} placeholder="For example: Stop products that do not pay back" />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg">Remove a product when all of these are true</legend>
          {d.exclude.map((c, i) => <CondRow key={i} label={`Remove condition ${i + 1}`} c={c} onChange={(n) => set({ exclude: d.exclude.map((x, j) => (j === i ? n : x)) })} onRemove={() => set({ exclude: d.exclude.filter((_, j) => j !== i) })} />)}
          {d.exclude.length < 5 && <Button type="button" variant="ghost" onClick={() => set({ exclude: [...d.exclude, { metric: "spend", op: "gte", value: 1000, windowDays: 7 }] })}><Plus size={14} aria-hidden /> Add a condition</Button>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg">But never remove it if any of these are true (optional)</legend>
          <p className="text-xs text-muted">For example: website revenue is at least 50,000 in the last 14 days.</p>
          {d.keep.map((c, i) => <CondRow key={i} label={`Keep condition ${i + 1}`} c={c} onChange={(n) => set({ keep: d.keep.map((x, j) => (j === i ? n : x)) })} onRemove={() => set({ keep: d.keep.filter((_, j) => j !== i) })} />)}
          {d.keep.length < 5 && <Button type="button" variant="ghost" onClick={() => set({ keep: [...d.keep, { metric: "websiteRevenue", op: "gte", value: 50000, windowDays: 14 }] })}><Plus size={14} aria-hidden /> Add a protection</Button>}
        </fieldset>

        <fieldset className="space-y-2 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-medium text-fg">Ask me first</legend>
          <label className="flex items-start gap-2 text-sm text-fg">
            <input type="checkbox" className="mt-1" checked={d.requireApproval} disabled={!canAdmin && d.requireApproval} onChange={(e) => set({ requireApproval: e.target.checked })} />
            <span>Wait for my approval before any product is removed. <span className="text-muted">{canAdmin ? "Recommended." : "Only an Admin can turn this off."}</span></span>
          </label>
          {needConfirm && (
            <label className="block space-y-1 text-sm">
              <span className="text-warning">Products will be removed from your ads automatically. Type NO APPROVAL to confirm.</span>
              <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Type NO APPROVAL to confirm" />
            </label>
          )}
        </fieldset>

        {prev && <PreviewResult preview={prev} />}
        {err && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={preview} disabled={busy}>Preview (dry run)</Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy || !d.name.trim()}>{busy ? "Working…" : "Save rule"}</Button>
      </div>
    </Dialog>
  );
}
