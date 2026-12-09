"use client";
import { useMemo, useState, useTransition } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/ui/empty-state";
import { parseHook, validateRule, coverage, COMMON_DELIMITERS, MAX_SLOTS, type HookRule, type HookAd } from "@/lib/hooks/parse";
import { saveHookSlotAction, deleteHookSlotAction, applyHookRulesAction } from "@/server/hooks/actions";

export interface DraftSlot { slot: number; name: string; rule: HookRule; isEnabled: boolean; saved: boolean }
type Kind = HookRule["kind"];

const blank = (kind: Kind): HookRule =>
  kind === "delimiter" ? { kind, delimiter: "|", index: 1 } : kind === "regex" ? { kind, pattern: "", group: "" } : { kind, key: "" };

export function RuleEditor({ initial, samples, totalAds, counts: initialCounts = {}, canEdit }: { initial: DraftSlot[]; samples: HookAd[]; totalAds: number; counts?: Record<number, number>; canEdit: boolean }) {
  const [slots, setSlots] = useState<DraftSlot[]>(initial);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<number | "apply" | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<number, number>>(initialCounts);

  const patch = (slot: number, p: Partial<DraftSlot>) => setSlots((s) => s.map((x) => (x.slot === slot ? { ...x, ...p, saved: false } : x)));
  const nextFree = useMemo(() => { for (let i = 1; i <= MAX_SLOTS; i++) if (!slots.some((s) => s.slot === i)) return i; return null; }, [slots]);

  function add() {
    if (nextFree == null) return;
    setSlots((s) => [...s, { slot: nextFree, name: "", rule: blank("delimiter"), isEnabled: true, saved: false }].sort((a, b) => a.slot - b.slot));
  }
  function save(s: DraftSlot) {
    setBusy(s.slot);
    start(async () => {
      const r = await saveHookSlotAction({ slot: s.slot, name: s.name, rule: s.rule, isEnabled: s.isEnabled });
      setBusy(null);
      if (r.ok) { setSlots((x) => x.map((y) => (y.slot === s.slot ? { ...y, saved: true } : y))); toast.success(`Saved "${s.name.trim()}"`); } else toast.error(r.error);
    });
  }
  function remove(s: DraftSlot) {
    if (!s.saved && !initial.some((i) => i.slot === s.slot)) { setSlots((x) => x.filter((y) => y.slot !== s.slot)); return; }
    if (!window.confirm(`Delete the hook "${s.name || `Hook ${s.slot}`}"? Its values on your ads will be removed.`)) return;
    setBusy(s.slot);
    start(async () => {
      const r = await deleteHookSlotAction(s.slot);
      setBusy(null);
      if (r.ok) { setSlots((x) => x.filter((y) => y.slot !== s.slot)); toast.success("Hook deleted"); } else toast.error(r.error);
    });
  }
  function apply() {
    setBusy("apply");
    start(async () => {
      const r = await applyHookRulesAction();
      setBusy(null);
      if (r.ok) {
        const msg = `Checked ${r.result.adsChecked} ads and found ${r.result.hooksWritten} hook values.`;
        setCounts(Object.fromEntries(r.result.perSlot.map((p) => [p.slot, p.matched])));
        setApplied(msg); toast.success("Hooks applied. " + msg);
      } else toast.error(r.error);
    });
  }

  const unsaved = slots.some((s) => !s.saved);
  const active = slots.filter((s) => s.isEnabled && !validateRule(s.rule));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted">
          A hook is a label for each ad, such as the offer or the opening line. We read it from your ad names, so name ads like <span className="whitespace-nowrap text-fg">Summer | 20% off | Reel</span>.
        </p>
        <span className="text-xs text-muted">{slots.length} of {MAX_SLOTS} hooks</span>
        <Button variant="secondary" onClick={add} disabled={!canEdit || nextFree == null}><Plus size={16} aria-hidden />Add hook</Button>
        <Button onClick={apply} disabled={!canEdit || pending || unsaved || slots.length === 0} title={unsaved ? "Save your changes first" : undefined}>
          <Wand2 size={16} aria-hidden />{busy === "apply" ? "Applying..." : "Apply to my ads"}
        </Button>
      </div>
      {!canEdit && <p role="status" className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-muted">You can view these rules. A Marketer or higher can change them.</p>}
      {applied && <p role="status" className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm">{applied} This only labels ads inside AdPilot; nothing changes in Meta or Google.</p>}
      {unsaved && slots.length > 0 && <p className="text-xs text-warning">You have unsaved changes. Save each hook before applying.</p>}

      {slots.length === 0 ? (
        <EmptyState icon={Wand2} title="No hooks yet" description="Add a hook and tell us where to find it in your ad names. You will see a live preview on your own ads before anything is saved."
          actions={canEdit ? <Button onClick={add}><Plus size={16} aria-hidden />Add your first hook</Button> : undefined} />
      ) : (
        <ul className="space-y-3">
          {slots.map((s) => (
            <SlotCard key={s.slot} s={s} applied={counts[s.slot]} totalAds={totalAds} canEdit={canEdit} busy={busy === s.slot} samples={samples}
              onChange={(p) => patch(s.slot, p)} onSave={() => save(s)} onRemove={() => remove(s)} />
          ))}
        </ul>
      )}

      {samples.length === 0 ? (
        <EmptyState title="No ads to preview yet" description="Connect an ad account (or load demo data) and your ad names will show here." />
      ) : active.length > 0 && (
        <section aria-label="Live preview" className="space-y-2">
          <h2 className="text-sm font-semibold">Live preview on {samples.length} of your ads{totalAds > samples.length ? ` (of ${totalAds})` : ""}</h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-max text-sm">
              <caption className="sr-only">Hook values found for sample ads</caption>
              <thead><tr className="border-b border-border text-left text-xs text-muted">
                <th scope="col" className="px-3 py-2 font-medium">Ad name</th>
                {active.map((s) => <th scope="col" key={s.slot} className="px-3 py-2 font-medium">{s.name || `Hook ${s.slot}`}</th>)}
              </tr></thead>
              <tbody>
                {samples.map((a, i) => (
                  <tr key={i} className="border-b border-border/60 last:border-0">
                    <th scope="row" className="max-w-[22rem] truncate px-3 py-2 text-left font-normal" title={a.name}>{a.name}</th>
                    {active.map((s) => { const v = parseHook(s.rule, a); return <td key={s.slot} className={v ? "px-3 py-2" : "px-3 py-2 text-muted"}>{v ?? "Not found"}</td>; })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function SlotCard({ s, applied, totalAds, canEdit, busy, samples, onChange, onSave, onRemove }: {
  s: DraftSlot; applied?: number; totalAds: number; canEdit: boolean; busy: boolean; samples: HookAd[];
  onChange: (p: Partial<DraftSlot>) => void; onSave: () => void; onRemove: () => void;
}) {
  const err = validateRule(s.rule);
  const cov = !err && samples.length ? coverage(s.rule, samples) : null;
  const id = `hook-${s.slot}`;
  const setRule = (p: Partial<HookRule>) => onChange({ rule: { ...s.rule, ...p } as HookRule });
  const ready = !!s.name.trim() && !err;
  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[12rem] flex-1">
          <label htmlFor={`${id}-name`} className="mb-1 block text-xs font-medium text-muted">Hook {s.slot} name</label>
          <Input id={`${id}-name`} value={s.name} disabled={!canEdit} maxLength={60} placeholder="e.g. Offer" onChange={(e) => onChange({ name: e.target.value })} />
        </div>
        <div className="w-full sm:w-52">
          <label htmlFor={`${id}-kind`} className="mb-1 block text-xs font-medium text-muted">Where to find it</label>
          <Select id={`${id}-kind`} value={s.rule.kind} disabled={!canEdit} onChange={(e) => onChange({ rule: blank(e.target.value as Kind) })}>
            <option value="delimiter">Part of the ad name</option>
            <option value="regex">Pattern in the ad name</option>
            <option value="tag">Campaign tag</option>
          </Select>
        </div>
        <Switch checked={s.isEnabled} onChange={(v) => onChange({ isEnabled: v })} label={`Hook ${s.slot} on`} disabled={!canEdit} />
      </div>

      {s.rule.kind === "delimiter" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-delim`} className="mb-1 block text-xs font-medium text-muted">Parts are separated by</label>
            <Input id={`${id}-delim`} list={`${id}-delims`} value={s.rule.delimiter} disabled={!canEdit} maxLength={5} onChange={(e) => setRule({ delimiter: e.target.value })} />
            <datalist id={`${id}-delims`}>{COMMON_DELIMITERS.map((d) => <option key={d} value={d} />)}</datalist>
          </div>
          <div>
            <label htmlFor={`${id}-idx`} className="mb-1 block text-xs font-medium text-muted">Use part number (1 = first, -1 = last)</label>
            <Input id={`${id}-idx`} type="number" value={s.rule.index} disabled={!canEdit} onChange={(e) => setRule({ index: Math.trunc(Number(e.target.value)) })} />
          </div>
        </div>
      )}
      {s.rule.kind === "regex" && (
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <div>
            <label htmlFor={`${id}-pat`} className="mb-1 block text-xs font-medium text-muted">Pattern (use a named group like (?&lt;offer&gt;...) to pick the value)</label>
            <Input id={`${id}-pat`} value={s.rule.pattern} disabled={!canEdit} maxLength={200} spellCheck={false} placeholder="(?<offer>Sale|Festive|New)" onChange={(e) => setRule({ pattern: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-grp`} className="mb-1 block text-xs font-medium text-muted">Group name (optional)</label>
            <Input id={`${id}-grp`} value={s.rule.group ?? ""} disabled={!canEdit} maxLength={30} placeholder="offer" onChange={(e) => setRule({ group: e.target.value })} />
          </div>
        </div>
      )}
      {s.rule.kind === "tag" && (
        <div>
          <label htmlFor={`${id}-tag`} className="mb-1 block text-xs font-medium text-muted">Tag name. We read tags written like theme:Festive on the ad&apos;s campaign</label>
          <Input id={`${id}-tag`} value={s.rule.key} disabled={!canEdit} maxLength={40} placeholder="theme" onChange={(e) => setRule({ key: e.target.value })} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className={`mr-auto text-xs ${err ? "text-danger" : "text-muted"}`}>
          {err ?? (cov ? (cov.matched === 0 ? "No sample ad matches yet. Check the separator or pattern." : `Found a value on ${cov.matched} of ${cov.total} sample ads (${cov.distinct} different).`) : "No ads to test on yet.")}
        </p>
        {s.saved && <span className="text-xs text-muted" data-testid={`applied-${s.slot}`}>Applied to {applied ?? 0} of {totalAds} ads</span>}
        {canEdit && <>
          <Button variant="danger" onClick={onRemove} disabled={busy} aria-label={`Delete hook ${s.name || s.slot}`}><Trash2 size={16} aria-hidden />Delete</Button>
          <Button variant="secondary" onClick={onSave} disabled={busy || !ready || s.saved}>{busy ? "Saving..." : s.saved ? "Saved" : "Save hook"}</Button>
        </>}
      </div>
    </li>
  );
}
