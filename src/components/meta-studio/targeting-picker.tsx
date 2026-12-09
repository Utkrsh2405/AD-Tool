"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { formatNumberIndian } from "@/lib/format";
import type { TargetingOption } from "@/lib/studio/meta-contract";
import { searchTargetingAction } from "@/server/meta-studio/targeting";

export type PickType = "interest" | "behavior" | "geo" | "language";
const LABEL: Record<PickType, string> = { interest: "Interests", behavior: "Behaviours", geo: "Places", language: "Languages" };
const HELP: Record<PickType, string> = {
  interest: "Things people like or follow, such as yoga or ethnic wear.",
  behavior: "How people act, such as frequent travellers or engaged shoppers.",
  geo: "States and cities in India.",
  language: "The language people use on Facebook.",
};

/** Live search of Meta targeting options with audience sizes. `onPick` gets the option and which list it came from. */
export function TargetingPicker({ accountId, types = ["interest", "behavior", "geo", "language"], selectedIds = [], onPick, actionLabel = "Add" }: {
  accountId: string; types?: PickType[]; selectedIds?: string[]; onPick: (o: TargetingOption, t: PickType) => void; actionLabel?: string;
}) {
  const [type, setType] = useState<PickType>(types[0]);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<TargetingOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const id = useId();

  useEffect(() => {
    const my = ++seq.current;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await searchTargetingAction(accountId, type, q);
        if (my !== seq.current) return;
        if (r.ok) { setRows(r.data); setError(null); } else setError(r.error);
      } catch {
        if (my === seq.current) setError("Search did not work. Please try again.");
      } finally {
        if (my === seq.current) setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [accountId, type, q]);

  return (
    <div className="space-y-3">
      {types.length > 1 && <Tabs label="What to search" items={types.map((t) => ({ id: t, label: LABEL[t] }))} value={type} onChange={(v) => { setType(v as PickType); setRows([]); }} />}
      <p className="text-xs text-muted">{HELP[type]}</p>
      <div className="relative">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <label htmlFor={`${id}-q`} className="sr-only">Search {LABEL[type].toLowerCase()}</label>
        <Input id={`${id}-q`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${LABEL[type].toLowerCase()}...`} className="pl-9" autoComplete="off" />
      </div>
      <div aria-live="polite" className="max-h-72 overflow-y-auto rounded-lg border border-border">
        {loading ? <div className="space-y-2 p-3" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div>
          : error ? <p role="alert" className="p-3 text-sm text-danger">{error}</p>
          : rows.length === 0 ? <p className="p-3 text-sm text-muted">{q.trim().length < 2 ? "Type at least two letters to search." : "Nothing found. Try a simpler word."}</p>
          : (
            <ul className="divide-y divide-border">
              {rows.map((o) => {
                const picked = selectedIds.includes(o.id);
                return (
                  <li key={`${o.type}-${o.id}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{o.name}</span>
                      <span className="block truncate text-xs text-muted">{[o.geoType, ...(o.path ?? []).slice(-2)].filter(Boolean).join(" · ")}</span>
                    </span>
                    {o.audienceSize !== undefined && <span className="shrink-0 text-xs tabular-nums text-muted" title="Estimated people on Meta in India">{formatNumberIndian(o.audienceSize)}</span>}
                    <Button variant={picked ? "ghost" : "secondary"} disabled={picked} onClick={() => onPick(o, type)} aria-label={`${actionLabel} ${o.name}`}>
                      {picked ? <Check size={14} aria-hidden /> : <Plus size={14} aria-hidden />}<span className="hidden sm:inline">{picked ? "Added" : actionLabel}</span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </div>
  );
}
