"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/format";
import { pushNow } from "@/server/productsets/actions";
import { friendlySyncError } from "./friendly";
import type { SyncView } from "./types";

export function PushButton({ setId, label = "Push now", variant = "secondary" }: { setId: string; label?: string; variant?: "primary" | "secondary" | "ghost" }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const router = useRouter();
  return (
    <span className="inline-flex flex-col items-start">
      <Button type="button" variant={variant} disabled={pending} onClick={() => start(async () => {
        const r = await pushNow(setId);
        setErr(r.ok ? null : r.error);
        setQueued(r.ok);
        if (r.ok) toast.success("Sending to your ad platforms. This takes a minute."); else toast.error(r.error);
        router.refresh();
      })}>
        {pending ? "Sending…" : label}
      </Button>
      {queued && !err && <span role="status" className="mt-1 text-xs text-muted">Request sent. Status updates below.</span>}
      {err && <span role="alert" className="mt-1 text-xs text-danger">{err}</span>}
    </span>
  );
}

export function SyncChips({ setId, syncs, canEdit }: { setId: string; syncs: SyncView[]; canEdit: boolean }) {
  const inFlight = syncs.some((x) => x.status !== "SUCCESS" && x.status !== "FAILED" && x.status !== "RATE_LIMITED");
  const router = useRouter();
  useEffect(() => {
    if (!inFlight) return;
    const started = Date.now();
    const t = setInterval(() => {
      if (Date.now() - started > 5 * 60_000) clearInterval(t);
      else router.refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [inFlight, router]);
  if (syncs.length === 0) return <Badge>Not sent anywhere yet</Badge>;
  return (
    <div className="flex flex-wrap items-start gap-2">
      {syncs.map((s) => {
        const name = s.platform === "META" ? "Meta" : "Google";
        if (s.status === "SUCCESS") return <Badge key={s.id} tone="success">{name} ✓ {timeAgo(s.lastPushedAt)}</Badge>;
        if (s.status === "FAILED") {
          const f = friendlySyncError(s.lastError, s.platform);
          return (
            <div key={s.id} className="space-y-1 text-xs">
              <div className="flex items-center gap-2">
                <Badge tone="danger">{name} needs attention</Badge>
                {canEdit && <PushButton setId={setId} label="Retry" variant="ghost" />}
              </div>
              <p className="text-muted">{f.message}</p>
              {canEdit && <details className="text-muted"><summary className="cursor-pointer">Details</summary><p className="mt-1 break-words">{f.details}</p></details>}
            </div>
          );
        }
        if (s.status === "RATE_LIMITED") return <Badge key={s.id} tone="warning">{name} is busy, will retry</Badge>;
        return <Badge key={s.id}>{name} sending…</Badge>;
      })}
    </div>
  );
}
