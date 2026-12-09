"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Field, SizeMeter } from "@/components/studio";
import type { ReachEstimate } from "@/lib/studio/meta-contract";
import { estimateReachAction } from "@/server/meta-studio/targeting";
import type { SavedAudienceForm } from "@/server/meta-studio/types";
import { TargetingPicker, type PickType } from "./targeting-picker";

const compact = (n: number) => (n >= 100_000 ? new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n) : new Intl.NumberFormat("en-IN").format(n));

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface2 px-2.5 py-1 text-xs">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="rounded-full p-0.5 text-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><X size={12} aria-hidden /></button>
    </span>
  );
}

/** Live estimate of how many people a targeting choice reaches. Re-checks shortly after every change. */
export function ReachPanel({ accountId, form, includeIds, excludeIds }: { accountId: string; form: SavedAudienceForm; includeIds?: string[]; excludeIds?: string[] }) {
  const [est, setEst] = useState<ReachEstimate | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const key = JSON.stringify([form, includeIds, excludeIds]);
  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await estimateReachAction(accountId, form, { includeIds, excludeIds });
        if (my !== seq.current) return;
        if (r.ok) { setEst(r.data); setErr(null); } else setErr(r.error);
      } catch { if (my === seq.current) setErr("Could not estimate right now."); }
      finally { if (my === seq.current) setLoading(false); }
    }, 500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, key]);
  return (
    <div className="rounded-lg border border-border bg-surface2 p-3" aria-live="polite">
      <p className="text-xs font-medium text-muted">Estimated people you can reach</p>
      {loading && !est ? <Skeleton className="mt-2 h-10" /> : err ? <p role="alert" className="mt-1 text-sm text-danger">{err}</p> : est && (
        <div className={loading ? "opacity-60" : ""}>
          <p className="mt-1 text-lg font-semibold tabular-nums">{compact(est.usersLower)} to {compact(est.usersUpper)} people</p>
          <SizeMeter className="mt-2" tier={est.tier} lower={est.usersLower} upper={est.usersUpper} />
        </div>
      )}
    </div>
  );
}

/** Age, gender and where/who to target. Used by saved audiences and the campaign builder. */
export function TargetingFields({ accountId, value, onChange, idPrefix = "tf" }: { accountId: string; value: SavedAudienceForm; onChange: (v: SavedAudienceForm) => void; idPrefix?: string }) {
  const set = (p: Partial<SavedAudienceForm>) => onChange({ ...value, ...p });
  const selected = [...value.interests.map((i) => i.id), ...value.behaviors.map((i) => i.id), ...value.regions.map((i) => i.key), ...value.cities.map((i) => i.key), ...value.languages.map((i) => String(i.id))];
  function pick(o: { id: string; name: string; geoType?: string }, t: PickType) {
    if (t === "interest") set({ interests: [...value.interests, { id: o.id, name: o.name }] });
    else if (t === "behavior") set({ behaviors: [...value.behaviors, { id: o.id, name: o.name }] });
    else if (t === "language") set({ languages: [...value.languages, { id: Number(o.id), name: o.name }] });
    else if (o.geoType === "city") set({ cities: [...value.cities, { key: o.id, name: o.name }] });
    else set({ regions: [...value.regions, { key: o.id, name: o.name }] });
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Youngest age" htmlFor={`${idPrefix}-amin`}><Input id={`${idPrefix}-amin`} type="number" min={18} max={65} value={value.ageMin} onChange={(e) => set({ ageMin: Math.min(65, Math.max(18, Number(e.target.value) || 18)) })} /></Field>
        <Field label="Oldest age" htmlFor={`${idPrefix}-amax`}><Input id={`${idPrefix}-amax`} type="number" min={18} max={65} value={value.ageMax} onChange={(e) => set({ ageMax: Math.min(65, Math.max(18, Number(e.target.value) || 65)) })} /></Field>
        <Field label="Gender" htmlFor={`${idPrefix}-gen`}><Select id={`${idPrefix}-gen`} value={value.genders} onChange={(e) => set({ genders: e.target.value as SavedAudienceForm["genders"] })}><option value="all">Everyone</option><option value="female">Women</option><option value="male">Men</option></Select></Field>
      </div>
      {value.ageMin > value.ageMax && <p role="alert" className="text-xs text-danger">The youngest age is above the oldest age.</p>}
      <div className="flex flex-wrap gap-1.5" aria-label="Your picks">
        {value.regions.map((r) => <Chip key={`r${r.key}`} label={`${r.name} (state)`} onRemove={() => set({ regions: value.regions.filter((x) => x.key !== r.key) })} />)}
        {value.cities.map((r) => <Chip key={`c${r.key}`} label={`${r.name} (city)`} onRemove={() => set({ cities: value.cities.filter((x) => x.key !== r.key) })} />)}
        {value.interests.map((r) => <Chip key={`i${r.id}`} label={r.name} onRemove={() => set({ interests: value.interests.filter((x) => x.id !== r.id) })} />)}
        {value.behaviors.map((r) => <Chip key={`b${r.id}`} label={r.name} onRemove={() => set({ behaviors: value.behaviors.filter((x) => x.id !== r.id) })} />)}
        {value.languages.map((r) => <Chip key={`l${r.id}`} label={r.name} onRemove={() => set({ languages: value.languages.filter((x) => x.id !== r.id) })} />)}
        {selected.length === 0 && <span className="text-xs text-muted">Nothing picked yet: this reaches all of India. Add places or interests below to narrow it.</span>}
      </div>
      <TargetingPicker accountId={accountId} selectedIds={selected} onPick={pick} />
    </div>
  );
}
