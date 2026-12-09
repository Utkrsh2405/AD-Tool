"use client";
import { useCallback, useEffect, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { formatInr } from "@/lib/format";
import { addExemption, getStoplossSummary, listExemptions, removeExemption, searchProducts, setExclusionCap } from "@/server/rules/api";
import type { ExemptionItem, ProductHit, StoplossSummary } from "@/server/rules/api-types";

/** Stop-loss status, exclusion limit editor (Admin) and the never-exclude list. Used inside EntityRulesPanel and usable on its own. */
export function StoplossControls(p: { orgId: string; canEdit: boolean; isAdmin: boolean; refreshKey?: number }) {
  const [sum, setSum] = useState<StoplossSummary | null>(null);
  const [ex, setEx] = useState<ExemptionItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cap, setCap] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [searching, setSearching] = useState(false);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([getStoplossSummary(p.orgId), listExemptions(p.orgId)]);
    if (a.ok) { setSum(a.summary); setCap(String(a.summary.capPct)); } else setErr(a.error);
    if (b.ok) setEx(b.items); else setErr(b.error);
  }, [p.orgId]);
  useEffect(() => { void load(); }, [load, p.refreshKey]);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      const r = await searchProducts(q);
      setSearching(false);
      if (r.ok) setHits(r.items);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function saveCap() {
    const r = await setExclusionCap("all", Number(cap));
    if (r.ok) { toast.success("Limit updated."); await load(); } else toast.error(r.error);
  }
  async function add(h: ProductHit) {
    const r = await addExemption(h.id);
    if (r.ok) { toast.success(`"${h.title}" will never be excluded.`); setQ(""); setHits([]); await load(); } else toast.error(r.error);
  }
  async function remove(i: ExemptionItem) {
    const r = await removeExemption(i.productId);
    if (r.ok) { toast.success(`"${i.title}" can be excluded again.`); await load(); } else toast.error(r.error);
  }

  if (err) return <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{err}</div>;
  if (!sum || !ex) return <div className="space-y-2" aria-busy="true" aria-label="Loading stop loss settings"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="space-y-3 p-4">
        <h3 className="text-sm font-semibold">Products kept out of ads</h3>
        <p className="text-2xl font-semibold">{sum.excludedCount} <span className="text-sm font-normal text-muted">of {sum.catalogSize} products ({sum.excludedPct}%)</span></p>
        <div className="h-2 overflow-hidden rounded-full bg-surface2" role="img" aria-label={`${sum.excludedPct}% of products excluded, limit ${sum.capPct}%`}>
          <div className="h-full bg-accent" style={{ width: `${Math.min(100, (sum.excludedPct / Math.max(1, sum.capPct)) * 100)}%` }} />
        </div>
        <p className="text-xs text-muted">Estimated spend saved in the last 30 days: about {formatInr(sum.estSaved30d)}. This is an estimate based on recent daily spend, not a measured figure.</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm"><span className="font-medium">Never exclude more than (% of products)</span>
            <Input type="number" min={1} max={100} className="!w-28" value={cap} disabled={!p.isAdmin} onChange={(e) => setCap(e.target.value)} />
          </label>
          {p.isAdmin ? <Button variant="secondary" onClick={() => void saveCap()}>Save limit</Button> : <span className="text-xs text-muted">Only an Admin can change this.</span>}
        </div>
        {sum.excluded.length > 0 && (
          <details className="text-sm"><summary className="cursor-pointer text-muted">See which products</summary>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">{sum.excluded.map((e) => <li key={e.id}>{e.title}</li>)}</ul>
          </details>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <h3 className="text-sm font-semibold">Never exclude these products</h3>
        <p className="text-xs text-muted">Products on this list are always left in your ads, whatever the numbers say.</p>
        {p.canEdit && (
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <Input aria-label="Search products to protect" placeholder="Search by product name" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            {(hits.length > 0 || searching) && (
              <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-md">
                {searching && hits.length === 0 && <li className="px-3 py-2 text-xs text-muted">Searching…</li>}
                {hits.map((h) => (
                  <li key={h.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void add(h)}>{h.title}</button></li>
                ))}
              </ul>
            )}
          </div>
        )}
        {ex.length === 0 ? <p className="text-sm text-muted">No products on the list yet.</p> : (
          <ul className="max-h-52 space-y-1 overflow-y-auto">
            {ex.map((i) => (
              <li key={i.productId} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <span className="min-w-0 truncate">{i.title}</span>
                {p.canEdit && <button type="button" className="rounded-lg p-1 text-muted hover:bg-surface2 hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Remove ${i.title} from the never-exclude list`} onClick={() => void remove(i)}><Trash2 size={14} aria-hidden /></button>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
