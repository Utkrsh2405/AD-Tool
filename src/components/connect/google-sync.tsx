"use client";
import { useEffect, useState } from "react";
import { Loader2, CheckCircle2 } from "lucide-react";

/** Inline first-sync progress for the Google connection. */
export function GoogleSyncInline() {
  const [pct, setPct] = useState<number | null>(null);
  const [state, setState] = useState("QUEUED");
  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const r = await fetch("/api/sync/status", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { connections: { platform: string; latestRun: { status: string; progressPct: number } | null }[] };
        const g = j.connections.find((c) => c.platform === "GOOGLE");
        if (!stop && g?.latestRun) { setPct(g.latestRun.progressPct); setState(g.latestRun.status); }
      } catch { /* retry next tick */ }
    }
    void tick();
    const t = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  if (pct === null) return null;
  const done = state === "SUCCESS";
  return (
    <div className="rounded-lg border border-border px-3 py-2 text-sm" aria-live="polite">
      <div className="flex items-center gap-2">
        {done ? <CheckCircle2 size={14} className="text-success" /> : <Loader2 size={14} className="animate-spin text-muted" />}
        <span>{done ? "First sync finished" : `Importing your Google data… ${Math.round(pct)}%`}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface2"><div className="h-full bg-accent transition-all" style={{ width: `${done ? 100 : pct}%` }} /></div>
    </div>
  );
}
