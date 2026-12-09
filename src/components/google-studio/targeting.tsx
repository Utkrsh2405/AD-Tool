"use client";
import { useEffect, useRef, useState } from "react";
import { MapPin, Plus, X } from "lucide-react";
import type { AdScheduleWindow, GeoSuggestion } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ChipSelect, Field } from "@/components/studio";
import { geoSuggestAction } from "@/server/google-studio/actions-search";
import { LANGUAGES } from "@/server/google-studio/pure";
import { cn } from "@/lib/utils";
import type { Form } from "./search-form";

function PlacePicker({ label, picked, onChange }: { label: string; picked: GeoSuggestion[]; onChange: (p: GeoSuggestion[]) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<GeoSuggestion[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      const r = await geoSuggestAction(q);
      if (mine !== seq.current) return;
      if (r.ok) { setRes(r.places.filter((p) => !picked.some((x) => x.id === p.id))); setErr(null); } else setErr(r.error);
    }, 300);
    return () => clearTimeout(t);
  }, [q, picked]);
  return (
    <div>
      <label htmlFor={`geo-${label}`} className="block text-sm font-medium">{label}</label>
      <Input id={`geo-${label}`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a state or city, like Pune" autoComplete="off" />
      {err && <p role="alert" className="mt-1 text-xs text-danger">{err}</p>}
      {res.length > 0 && (
        <ul className="mt-1 divide-y divide-border rounded-lg border border-border bg-card" aria-label={`${label} suggestions`}>
          {res.map((p) => (
            <li key={p.id}><button type="button" onClick={() => { onChange([...picked, p]); setQ(""); setRes([]); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><MapPin size={14} aria-hidden className="text-muted" />{p.canonicalName}<span className="ml-auto text-xs text-muted">{p.type}</span></button></li>
          ))}
        </ul>
      )}
      {picked.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <li key={p.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface2 px-2 py-0.5 text-xs">{p.name}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(picked.filter((x) => x.id !== p.id))} className="rounded-full hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><X size={12} aria-hidden /></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LocationsSection({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
        <div><p className="text-sm font-medium">All of India</p><p className="text-xs text-muted">Turn off to pick specific states or cities.</p></div>
        <Switch label="Target all of India" checked={f.indiaWide} onChange={(v) => set({ indiaWide: v })} />
      </div>
      {!f.indiaWide && <PlacePicker label="Show ads in" picked={f.includePlaces} onChange={(p) => set({ includePlaces: p })} />}
      <PlacePicker label="Do not show ads in" picked={f.excludePlaces} onChange={(p) => set({ excludePlaces: p })} />
      <Field label="Who counts as being in the area" htmlFor="presence" hint="Most stores should choose People in the area, so you do not pay for people only searching about it.">
        <Select id="presence" value={f.presence} onChange={(e) => set({ presence: e.target.value as Form["presence"] })}>
          <option value="PRESENCE">People in the area (recommended)</option>
          <option value="PRESENCE_OR_INTEREST">People in or interested in the area</option>
        </Select>
      </Field>
      <div>
        <p className="text-sm font-medium">Radius around a point (optional)</p>
        <p className="text-xs text-muted">Good for a physical store. Enter its latitude and longitude (find them in Google Maps by right-clicking a spot).</p>
        {f.radius.map((r, i) => (
          <div key={i} className="mt-2 grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <div><label className="text-xs text-muted" htmlFor={`lat-${i}`}>Latitude</label><Input id={`lat-${i}`} type="number" step="any" value={r.lat} onChange={(e) => set({ radius: f.radius.map((x, j) => (j === i ? { ...x, lat: Number(e.target.value) } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`lng-${i}`}>Longitude</label><Input id={`lng-${i}`} type="number" step="any" value={r.lng} onChange={(e) => set({ radius: f.radius.map((x, j) => (j === i ? { ...x, lng: Number(e.target.value) } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`km-${i}`}>Radius (km)</label><Input id={`km-${i}`} type="number" min={1} max={800} value={r.radiusKm} onChange={(e) => set({ radius: f.radius.map((x, j) => (j === i ? { ...x, radiusKm: Number(e.target.value) } : x)) })} /></div>
            <Button variant="ghost" aria-label={`Remove radius ${i + 1}`} onClick={() => set({ radius: f.radius.filter((_, j) => j !== i) })} className="px-2"><X size={14} aria-hidden /></Button>
          </div>
        ))}
        <Button variant="secondary" className="mt-2" disabled={f.radius.length >= 10} onClick={() => set({ radius: [...f.radius, { lat: 12.9716, lng: 77.5946, radiusKm: 10 }] })}><Plus size={14} aria-hidden /> Add radius</Button>
      </div>
      <div>
        <p className="mb-1 text-sm font-medium">Languages your customers use</p>
        <ChipSelect label="Languages" multiple options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))} value={f.languageIds} onChange={(v) => set({ languageIds: v })} />
      </div>
    </div>
  );
}

const DAYS: AdScheduleWindow["day"][] = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

function toGrid(w: AdScheduleWindow[]) {
  const grid: Record<string, boolean[]> = {}; const adj: Record<string, number> = {};
  for (const d of DAYS) grid[d] = Array(24).fill(w.length === 0);
  for (const x of w) { if (grid[x.day] && w.length) { /* first window for a day clears default */ } }
  if (w.length) {
    for (const d of DAYS) grid[d] = Array(24).fill(false);
    for (const x of w) { for (let h = x.startHour; h < x.endHour; h++) grid[x.day]![h] = true; if (x.bidAdjustmentPct) adj[x.day] = x.bidAdjustmentPct; }
  }
  return { grid, adj };
}
function toWindows(grid: Record<string, boolean[]>, adj: Record<string, number>): AdScheduleWindow[] {
  if (DAYS.every((d) => grid[d]!.every(Boolean)) && Object.values(adj).every((v) => !v)) return [];
  const out: AdScheduleWindow[] = [];
  for (const d of DAYS) {
    let start = -1;
    for (let h = 0; h <= 24; h++) {
      const on = h < 24 && grid[d]![h];
      if (on && start < 0) start = h;
      if (!on && start >= 0) { out.push({ day: d, startHour: start, endHour: h, ...(adj[d] ? { bidAdjustmentPct: adj[d] } : {}) }); start = -1; }
    }
  }
  return out;
}

export function ScheduleSection({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  const [state, setState] = useState(() => toGrid(f.schedule));
  const apply = (grid: Record<string, boolean[]>, adj: Record<string, number>) => { setState({ grid, adj }); set({ schedule: toWindows(grid, adj) }); };
  const allOn = f.schedule.length === 0;
  const [today, setToday] = useState("");
  useEffect(() => { setToday(new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)); }, []);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start date" htmlFor="start-date" optional hint="Dates use Indian time (IST)."><Input id="start-date" type="date" value={f.startDate} min={today || undefined} onChange={(e) => set({ startDate: e.target.value })} /></Field>
        <Field label="End date" htmlFor="end-date" optional error={f.startDate && f.endDate && f.endDate < f.startDate ? "End date must be after the start date." : undefined}><Input id="end-date" type="date" value={f.endDate} min={f.startDate || today || undefined} onChange={(e) => set({ endDate: e.target.value })} /></Field>
      </div>
      <div>
        <div className="flex items-center justify-between"><p className="text-sm font-medium">Hours your ads can show</p><Button variant="ghost" onClick={() => apply(toGrid([]).grid, {})}>Show all day, every day</Button></div>
        <p className="text-xs text-muted">{allOn ? "Showing all hours. Click squares to turn hours off, and set a bid change for the busy days." : "Dark squares are on. Bid change raises or lowers what you pay in those hours."}</p>
        <div className="mt-2 overflow-x-auto">
          <div className="min-w-[640px] space-y-1">
            <div className="grid grid-cols-[88px_1fr_80px] items-end gap-2 text-[10px] text-muted"><span /><div className="grid grid-cols-24 gap-px" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>{Array.from({ length: 24 }).map((_, h) => <span key={h} className="text-center">{h % 6 === 0 ? hourLabel(h) : ""}</span>)}</div><span>Bid change %</span></div>
            {DAYS.map((d) => (
              <div key={d} className="grid grid-cols-[88px_1fr_80px] items-center gap-2">
                <span className="text-xs">{d.charAt(0) + d.slice(1).toLowerCase()}</span>
                <div className="grid gap-px" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                  {state.grid[d]!.map((on, h) => (
                    <button key={h} type="button" aria-pressed={on} aria-label={`${d.toLowerCase()} ${hourLabel(h)}`} onClick={() => apply({ ...state.grid, [d]: state.grid[d]!.map((x, i) => (i === h ? !x : x)) }, state.adj)}
                      className={cn("h-6 rounded-[3px] border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", on ? "bg-accent" : "bg-surface2")} />
                  ))}
                </div>
                <Input aria-label={`${d.toLowerCase()} bid change percent`} type="number" min={-90} max={900} value={state.adj[d] ?? ""} placeholder="0" onChange={(e) => apply(state.grid, { ...state.adj, [d]: e.target.value === "" ? 0 : Number(e.target.value) })} className="px-2 py-1" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DevicesNetworks({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  const dev = (k: "mobilePct" | "desktopPct" | "tabletPct", label: string) => (
    <Field label={`${label} bid change %`} htmlFor={`dev-${k}`} hint="-100 hides ads on this device. 20 pays 20% more.">
      <Input id={`dev-${k}`} type="number" min={-100} max={900} value={f.devices[k] ?? ""} placeholder="0" onChange={(e) => set({ devices: { ...f.devices, [k]: e.target.value === "" ? undefined : Number(e.target.value) } })} />
    </Field>
  );
  const net = (k: keyof Form["network"], title: string, help: string) => (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
      <div><p className="text-sm font-medium">{title}</p><p className="text-xs text-muted">{help}</p></div>
      <Switch label={title} checked={f.network[k]} onChange={(v) => set({ network: { ...f.network, [k]: v } })} />
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">{dev("mobilePct", "Mobile")}{dev("desktopPct", "Computer")}{dev("tabletPct", "Tablet")}</div>
      <div className="space-y-2">
        {net("searchNetwork", "Google Search", "Your ads next to Google search results.")}
        {net("searchPartners", "Search partners", "Other search sites that partner with Google. Often lower quality.")}
        {net("displayNetwork", "Display network", "Banner ads across websites. Usually not wanted for a Search campaign.")}
      </div>
    </div>
  );
}
