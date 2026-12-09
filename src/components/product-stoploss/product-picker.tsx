"use client";
import { useEffect, useId, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { searchStoplossProducts } from "@/server/product-stoploss/actions";

export interface PickedProduct { id: string; title: string }

/** Type-ahead product search. Picking a product calls onPick; the chosen one is shown with a clear button. */
export function ProductPicker({ value, onPick, label = "Search your products" }: { value: PickedProduct | null; onPick: (p: PickedProduct | null) => void; label?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PickedProduct[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const listId = useId();

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); setFailed(false); return; }
    let live = true;
    setBusy(true);
    const t = window.setTimeout(() => {
      searchStoplossProducts(q).then((r) => { if (live) { setHits(r); setFailed(false); } }).catch(() => { if (live) setFailed(true); }).finally(() => { if (live) setBusy(false); });
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface2 px-3 py-2 text-sm">
        <span className="min-w-0 truncate text-fg">{value.title}</span>
        <button type="button" onClick={() => onPick(null)} aria-label={`Clear ${value.title}`} className="rounded p-1 text-muted hover:text-fg"><X size={14} aria-hidden /></button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a product name" aria-label={label} aria-controls={listId} className="pl-8" />
      </div>
      <ul id={listId} aria-label="Matching products" className="max-h-48 divide-y divide-border overflow-auto rounded-lg border border-border bg-card empty:hidden">
        {hits.map((h) => (
          <li key={h.id}>
            <button type="button" onClick={() => onPick(h)} className="w-full px-3 py-2 text-left text-sm text-fg hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{h.title}</button>
          </li>
        ))}
      </ul>
      {failed && <p role="alert" className="text-xs text-danger">Search failed. Please try again.</p>}
      {!failed && !busy && q.trim().length >= 2 && hits.length === 0 && <p className="text-xs text-muted">No products match "{q.trim()}".</p>}
    </div>
  );
}
