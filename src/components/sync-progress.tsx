"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { PLATFORM_LABEL } from "@/lib/utils";

export interface SyncItem {
  platform: "SHOPIFY" | "META" | "GOOGLE";
  status: string;
  progressPct: number;
  rowsUpserted: number;
  error?: string | null;
}

const COPY = {
  SHOPIFY: "Importing your last 90 days of orders. Older stores take a few minutes.",
  META: "Pulling your last 90 days of Meta ad spend…",
  GOOGLE: "Pulling your last 90 days of Google ad spend…",
} as const;

export function SyncProgress({ item }: { item: SyncItem }) {
  const done = item.status === "SUCCESS";
  const failed = item.status === "FAILED";
  const waiting = item.status === "RATE_LIMITED";
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{PLATFORM_LABEL[item.platform]}</span>
        <span className="text-muted">{done ? "Done" : failed ? "Failed" : `${item.progressPct}%`}</span>
      </div>
      <Progress value={done ? 100 : item.progressPct} />
      <p className="text-xs text-muted">
        {done && `All set. ${item.rowsUpserted.toLocaleString("en-IN")} records imported.`}
        {failed && (<>Something went wrong with this sync. <a href="/settings/connections" className="text-accent underline">Retry from Connections</a>.</>)}
        {waiting && "The platform asked us to slow down. Resuming automatically…"}
        {!done && !failed && !waiting && COPY[item.platform]}
      </p>
    </div>
  );
}

interface StatusResponse {
  connections: { platform: SyncItem["platform"]; latestRun: Omit<SyncItem, "platform"> | null }[];
}

/** Polls /api/sync/status every 2s and renders one SyncProgress per connection. */
export function SyncPanel({ autoAdvanceTo }: { autoAdvanceTo?: string } = {}) {
  const router = useRouter();
  const [items, setItems] = useState<SyncItem[] | null>(null);
  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const r = await fetch("/api/sync/status", { cache: "no-store" });
        if (r.ok) {
          const j = (await r.json()) as StatusResponse;
          if (!stop)
            setItems(
              j.connections.map((c) => ({
                platform: c.platform,
                status: c.latestRun?.status ?? "QUEUED",
                progressPct: c.latestRun?.progressPct ?? 0,
                rowsUpserted: c.latestRun?.rowsUpserted ?? 0,
                error: c.latestRun?.error,
              })),
            );
        }
      } catch { /* transient network error: next tick retries */ }
    }
    void tick();
    const t = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  const allDone = !!items && items.length > 0 && items.every((i) => i.status === "SUCCESS");
  useEffect(() => {
    if (!allDone || !autoAdvanceTo) return;
    const t = setTimeout(() => router.push(autoAdvanceTo), 2500);
    return () => clearTimeout(t);
  }, [allDone, autoAdvanceTo, router]);
  if (!items) return <p className="text-sm text-muted" aria-live="polite">Checking progress…</p>;
  if (!items.length) return <p className="text-sm text-muted">Nothing to sync yet. Connect your store first.</p>;
  return (
    <div className="space-y-5" aria-live="polite">
      {items.map((i) => <SyncProgress key={i.platform} item={i} />)}
      {allDone && <p className="flex items-center gap-2 text-sm font-medium text-success"><CheckCircle2 size={16} />Everything is imported. Taking you to the last step…</p>}
    </div>
  );
}
