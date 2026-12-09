"use client";
import { useEffect, useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/format";
import { getFeedLogs } from "@/server/feeds/actions";
import type { FeedLogRow } from "@/lib/feeds/types";

const STEP_LABEL: Record<string, string> = { FETCH: "Connect", FILTER: "Filter", MAP: "Map", PUBLISH: "Download" };

/** "View logs" for one step (or all). Reloads on demand. */
export function LogsPanel({ feedId, step, initial }: { feedId: string; step?: string; initial: FeedLogRow[] }) {
  const [logs, setLogs] = useState<FeedLogRow[]>(initial);
  const [pending, start] = useTransition();
  useEffect(() => { setLogs(initial); }, [initial]);
  const refresh = () => start(async () => {
    const r = await getFeedLogs(feedId, step);
    if (r.ok) setLogs(r.logs); else toast.error(r.error);
  });
  const shown = step ? logs.filter((l) => l.step === step) : logs;
  return (
    <div className="rounded-lg border border-border bg-surface2/40 p-3" aria-live="polite">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-medium">Activity log{step ? ` (${STEP_LABEL[step] ?? step})` : ""}</h4>
        <Button variant="ghost" onClick={refresh} disabled={pending} aria-label="Refresh logs"><RefreshCw size={14} className={pending ? "animate-spin" : ""} /> Refresh</Button>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted">Nothing has happened here yet.</p>
      ) : (
        <ul className="max-h-60 space-y-1.5 overflow-y-auto text-sm">
          {shown.map((l) => (
            <li key={l.id} className="flex flex-wrap items-start gap-2">
              <Badge tone={l.level === "ERROR" ? "danger" : l.level === "WARN" ? "warning" : "neutral"}>{l.level === "ERROR" ? "Problem" : l.level === "WARN" ? "Heads up" : "Info"}</Badge>
              <span className="min-w-0 flex-1 break-words">{l.message}</span>
              <span className="text-xs text-muted" suppressHydrationWarning>{timeAgo(l.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
