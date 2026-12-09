"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Activity, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { disconnect, resyncNow } from "@/app/(app)/settings/connections/actions";
import { testConnection } from "@/app/(app)/settings/connections/manual-actions";

/** Resync / test / disconnect with toast feedback and an optimistic "syncing" state. */
export function ConnectionActions({
  connectionId,
  isAdmin,
  demo,
  showTest,
}: {
  connectionId: string;
  isAdmin: boolean;
  demo?: boolean;
  showTest?: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [syncing, setSyncing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  function resync() {
    setSyncing(true);
    const fd = new FormData();
    fd.set("connectionId", connectionId);
    start(async () => {
      try {
        await resyncNow(fd);
        toast.success(demo ? "Demo mode: refreshed sample data." : "Sync started. New numbers will appear in a few minutes.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not start the sync.");
      } finally {
        setSyncing(false);
        router.refresh();
      }
    });
  }

  function test() {
    start(async () => {
      const r = await testConnection(connectionId);
      if (r.ok) {
        toast.success(r.message);
        if (r.warning) toast.info(r.warning);
      } else toast.error(r.message);
    });
  }

  function remove() {
    const fd = new FormData();
    fd.set("connectionId", connectionId);
    start(async () => {
      try {
        await disconnect(fd);
        toast.success("Disconnected. Your synced data was removed.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not disconnect.");
      } finally {
        setConfirming(false);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={resync} disabled={busy || syncing}>
        {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        {syncing ? "Syncing…" : "Resync now"}
      </Button>
      {showTest && !demo && (
        <Button variant="ghost" onClick={test} disabled={busy}><Activity size={14} />Test connection</Button>
      )}
      {isAdmin && !demo && (
        confirming ? (
          <span className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2 py-1 text-sm" role="alertdialog" aria-label="Confirm disconnect">
            <span>Remove this account and its synced data?</span>
            <Button variant="danger" onClick={remove} disabled={busy}>Yes, disconnect</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
          </span>
        ) : (
          <Button variant="ghost" onClick={() => setConfirming(true)} className="text-danger"><Trash2 size={14} />Disconnect</Button>
        )
      )}
    </div>
  );
}
