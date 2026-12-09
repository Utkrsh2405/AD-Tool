"use client";
import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ListQuery } from "@/server/campaign-manager/campaigns/metrics";

export const BUCKET: Record<string, string> = { PERFORMANCE: "Performance", BRANDING: "Branding", RETENTION: "Retention", UNCATEGORIZED: "Uncategorised" };
const OBJECTIVE: Record<string, string> = { OUTCOME_SALES: "Sales", OUTCOME_LEADS: "Leads", OUTCOME_TRAFFIC: "Traffic", OUTCOME_AWARENESS: "Awareness", OUTCOME_ENGAGEMENT: "Engagement", PMAX: "Performance Max", PERFORMANCE_MAX: "Performance Max", SHOPPING: "Shopping", SEARCH: "Search" };
export const objectiveLabel = (o: string) => OBJECTIVE[o] ?? o.replace(/^OUTCOME_/, "").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

type Patch = Record<string, string | null>;

/** Dropdown filters (type, objective, ownership, duration) plus a "More" panel (minimum spend, ROAS band). */
export function CampaignFilters({ q, options, setParams }: { q: ListQuery; options: { objectives: string[]; owners: string[] }; setParams: (p: Patch) => void }) {
  const [open, setOpen] = useState(false);
  const [minSpend, setMinSpend] = useState(q.minSpend == null ? "" : String(q.minSpend));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setMinSpend(q.minSpend == null ? "" : String(q.minSpend)), [q.minSpend]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const moreCount = (q.minSpend != null ? 1 : 0) + (q.roas ? 1 : 0);
  const any = !!(q.type || q.objective || q.owner || q.duration || moreCount || q.q);
  return (
    <>
      <Select aria-label="Type of spend" className="w-auto" value={q.type} onChange={(e) => setParams({ type: e.target.value || null })}>
        <option value="">All types</option>
        {Object.entries(BUCKET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select>
      <Select aria-label="Objective" className="w-auto" value={q.objective} onChange={(e) => setParams({ objective: e.target.value || null })}>
        <option value="">All objectives</option>
        {options.objectives.map((o) => <option key={o} value={o}>{objectiveLabel(o)}</option>)}
      </Select>
      {options.owners.length > 0 && (
        <Select aria-label="Owner" className="w-auto" value={q.owner} onChange={(e) => setParams({ owner: e.target.value || null })}>
          <option value="">Anyone</option>
          {options.owners.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      )}
      <Select aria-label="How long it has run" className="w-auto" value={q.duration} onChange={(e) => setParams({ duration: e.target.value || null })}>
        <option value="">Any duration</option>
        <option value="new">Started this week</option>
        <option value="month">1 week to 1 month</option>
        <option value="quarter">1 to 3 months</option>
        <option value="old">Over 3 months</option>
      </Select>
      <div ref={ref} className="relative">
        <Button variant="secondary" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
          <SlidersHorizontal aria-hidden size={15} className="mr-1.5" />More{moreCount ? ` (${moreCount})` : ""}
        </Button>
        {open && (
          <div role="dialog" aria-label="More filters" className="absolute left-0 z-30 mt-1 w-64 animate-fade-in space-y-3 rounded-xl border border-border bg-card p-3 shadow-lg">
            <label className="block text-xs text-muted">Minimum spend in this range (₹)
              <Input inputMode="numeric" className="mt-1" value={minSpend} onChange={(e) => setMinSpend(e.target.value)} placeholder="e.g. 5000" />
            </label>
            <label className="block text-xs text-muted">Return on ad spend
              <Select className="mt-1" value={q.roas} onChange={(e) => setParams({ roas: e.target.value || null })}>
                <option value="">Any</option><option value="below1">Losing money (under 1x)</option><option value="1to2">1x to 2x</option><option value="above2">2x and above</option>
              </Select>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => { setMinSpend(""); setParams({ minSpend: null, roas: null }); setOpen(false); }}>Reset</Button>
              <Button onClick={() => { const n = Number(minSpend); setParams({ minSpend: minSpend.trim() !== "" && Number.isFinite(n) && n >= 0 ? String(n) : null }); setOpen(false); }}>Apply</Button>
            </div>
          </div>
        )}
      </div>
      {any && <Button variant="ghost" onClick={() => setParams({ type: null, objective: null, owner: null, duration: null, minSpend: null, roas: null, q: null })}>Clear filters</Button>}
    </>
  );
}
