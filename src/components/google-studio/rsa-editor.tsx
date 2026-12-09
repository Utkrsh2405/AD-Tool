"use client";
import { useId, useState } from "react";
import { Pin, Plus, Trash2 } from "lucide-react";
import type { RsaPin, RsaSpec, SearchKeyword } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { rsaStrength } from "@/server/google-studio/pure";
import { cn } from "@/lib/utils";

const TONE = { POOR: "danger", AVERAGE: "warning", GOOD: "success", EXCELLENT: "success" } as const;

function Line({ value, max, label, onChange, onRemove, pin, onPin, positions, placeholder }: {
  value: string; max: number; label: string; onChange: (v: string) => void; onRemove?: () => void;
  pin?: 1 | 2 | 3; onPin: (p: 1 | 2 | 3 | undefined) => void; positions: number; placeholder?: string;
}) {
  const over = value.length > max;
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <Input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={over || undefined} className={cn(over && "border-danger")} />
        <p className={cn("mt-0.5 text-right text-[11px] tabular-nums", over ? "text-danger" : "text-muted")}>{value.length}/{max}</p>
      </div>
      <Select aria-label={`${label}: pin position`} value={pin ?? ""} onChange={(e) => onPin(e.target.value ? (Number(e.target.value) as 1 | 2 | 3) : undefined)} className="w-24 shrink-0">
        <option value="">No pin</option>
        {Array.from({ length: positions }).map((_, i) => <option key={i} value={i + 1}>Pin {i + 1}</option>)}
      </Select>
      {onRemove && <Button variant="ghost" aria-label={`Remove ${label}`} onClick={onRemove} className="px-2"><Trash2 size={14} aria-hidden /></Button>}
    </div>
  );
}

export function RsaEditor({ rsa, onChange, keywords, finalUrl }: { rsa: RsaSpec; onChange: (r: RsaSpec) => void; keywords: SearchKeyword[]; finalUrl: string }) {
  const id = useId();
  const [kwPick, setKwPick] = useState("");
  const pins = rsa.pins ?? {};
  const pinOf = (kind: "headlines" | "descriptions", text: string): 1 | 2 | 3 | undefined => (pins[kind] ?? []).find((p) => p.text === text && text)?.position;
  const setPin = (kind: "headlines" | "descriptions", text: string, pos: 1 | 2 | 3 | undefined) => {
    const rest = (pins[kind] ?? []).filter((p) => p.text !== text);
    const next: RsaPin[] = pos && text ? [...rest, { text, position: pos }] : rest;
    onChange({ ...rsa, pins: { ...pins, [kind]: next } });
  };
  const setH = (i: number, v: string) => {
    const old = rsa.headlines[i] ?? "";
    const headlines = rsa.headlines.map((h, j) => (j === i ? v : h));
    const p = pinOf("headlines", old);
    const hp = (pins.headlines ?? []).filter((x) => x.text !== old);
    onChange({ ...rsa, headlines, pins: { ...pins, headlines: p && v ? [...hp, { text: v, position: p }] : hp } });
  };
  const setD = (i: number, v: string) => {
    const old = rsa.descriptions[i] ?? "";
    const descriptions = rsa.descriptions.map((h, j) => (j === i ? v : h));
    const p = pinOf("descriptions", old);
    const dp = (pins.descriptions ?? []).filter((x) => x.text !== old);
    onChange({ ...rsa, descriptions, pins: { ...pins, descriptions: p && v ? [...dp, { text: v, position: p }] : dp } });
  };
  const s = rsaStrength(rsa, keywords);
  const hs = rsa.headlines.filter(Boolean);
  const ds = rsa.descriptions.filter(Boolean);
  const host = (() => { try { return new URL(finalUrl).hostname.replace(/^www\./, ""); } catch { return "www.example.com"; } })();
  const insertKeyword = () => {
    if (!kwPick) return;
    const i = rsa.headlines.findIndex((h) => !h.trim());
    const text = kwPick.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 30);
    if (i >= 0) setH(i, text); else if (rsa.headlines.length < 15) onChange({ ...rsa, headlines: [...rsa.headlines, text] });
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium">Headlines <span className="font-normal text-muted">({rsa.headlines.length}/15, need at least 3)</span></h4>
            <div className="flex items-center gap-2">
              <Select aria-label="Pick a keyword to use as a headline" value={kwPick} onChange={(e) => setKwPick(e.target.value)} className="w-40">
                <option value="">Use a keyword...</option>
                {keywords.map((k) => <option key={k.text + k.matchType} value={k.text}>{k.text}</option>)}
              </Select>
              <Button variant="secondary" onClick={insertKeyword} disabled={!kwPick}>Add as headline</Button>
            </div>
          </div>
          <p className="mb-2 text-xs text-muted">Headlines are the big blue lines. Google mixes them to find what works. Pinning forces a line into a spot, but limits testing.</p>
          <div className="space-y-2">
            {rsa.headlines.map((h, i) => (
              <Line key={i} value={h} max={30} label={`Headline ${i + 1}`} pin={pinOf("headlines", h)} positions={3}
                onChange={(v) => setH(i, v)} onPin={(p) => setPin("headlines", h, p)}
                onRemove={rsa.headlines.length > 3 ? () => onChange({ ...rsa, headlines: rsa.headlines.filter((_, j) => j !== i) }) : undefined} />
            ))}
          </div>
          <Button variant="ghost" className="mt-2" disabled={rsa.headlines.length >= 15} onClick={() => onChange({ ...rsa, headlines: [...rsa.headlines, ""] })}><Plus size={14} aria-hidden /> Add headline</Button>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-medium">Descriptions <span className="font-normal text-muted">({rsa.descriptions.length}/4, need at least 2)</span></h4>
          <div className="space-y-2">
            {rsa.descriptions.map((d, i) => (
              <Line key={i} value={d} max={90} label={`Description ${i + 1}`} pin={pinOf("descriptions", d)} positions={2}
                onChange={(v) => setD(i, v)} onPin={(p) => setPin("descriptions", d, p)}
                onRemove={rsa.descriptions.length > 2 ? () => onChange({ ...rsa, descriptions: rsa.descriptions.filter((_, j) => j !== i) }) : undefined} />
            ))}
          </div>
          <Button variant="ghost" className="mt-2" disabled={rsa.descriptions.length >= 4} onClick={() => onChange({ ...rsa, descriptions: [...rsa.descriptions, ""] })}><Plus size={14} aria-hidden /> Add description</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor={`${id}-p1`} className="text-xs text-muted">Path 1 (shown after the web address)</label><Input id={`${id}-p1`} maxLength={15} value={rsa.path1 ?? ""} onChange={(e) => onChange({ ...rsa, path1: e.target.value })} placeholder="shoes" /></div>
          <div><label htmlFor={`${id}-p2`} className="text-xs text-muted">Path 2</label><Input id={`${id}-p2`} maxLength={15} value={rsa.path2 ?? ""} onChange={(e) => onChange({ ...rsa, path2: e.target.value })} placeholder="running" /></div>
          <div><label htmlFor={`${id}-u`} className="text-xs text-muted">Page for this ad (optional)</label><Input id={`${id}-u`} type="url" value={rsa.finalUrl ?? ""} onChange={(e) => onChange({ ...rsa, finalUrl: e.target.value })} placeholder="Uses campaign page" /></div>
        </div>
      </div>

      <aside aria-label="Ad preview and strength" className="space-y-3 xl:sticky xl:top-20 xl:self-start">
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[11px] text-muted">Preview (Google picks the final mix)</p>
          <p className="mt-2 text-xs"><span className="font-semibold">Ad</span> · {host}{rsa.path1 ? `/${rsa.path1}` : ""}{rsa.path2 ? `/${rsa.path2}` : ""}</p>
          <p className="mt-1 text-base leading-snug text-accent">{(hs.slice(0, 3).join(" | ") || "Your headlines show here")}</p>
          <p className="mt-1 text-sm text-muted">{ds.slice(0, 2).join(" ") || "Your descriptions show here."}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between"><p className="text-sm font-medium">Ad strength</p><Badge tone={TONE[s.strength]}>{s.strength.toLowerCase()}</Badge></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2" role="progressbar" aria-label="Ad strength" aria-valuenow={s.score} aria-valuemin={0} aria-valuemax={100}><div className={cn("h-full", s.score >= 65 ? "bg-success" : s.score >= 40 ? "bg-warning" : "bg-danger")} style={{ width: `${s.score}%` }} /></div>
          {s.tips.length > 0 ? <ul className="mt-3 space-y-1 text-xs text-muted">{s.tips.map((t) => <li key={t} className="flex gap-1.5"><Pin size={11} aria-hidden className="mt-0.5 shrink-0" />{t}</li>)}</ul> : <p className="mt-3 text-xs text-success">Looks great. Google will have plenty to test.</p>}
          <p className="mt-2 text-[11px] text-muted">This is our estimate. Google gives the official rating after you create the ad.</p>
        </div>
      </aside>
    </div>
  );
}
