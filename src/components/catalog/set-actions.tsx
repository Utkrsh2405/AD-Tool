"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { deleteSet, setPaused } from "@/server/productsets/actions";
import { PushButton } from "./sync-chips";

export function SetActions({ id, paused, canEdit, canDelete, memberCount = 0, platforms = [] }: { id: string; paused: boolean; canEdit: boolean; canDelete: boolean; memberCount?: number; platforms?: string[] }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  if (!canEdit) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!paused && <PushButton setId={id} variant="primary" label="Push now" />}
      <Button type="button" variant="secondary" disabled={pending} onClick={() => start(async () => {
        const r = await setPaused(id, !paused);
        setErr(r.ok ? null : r.error);
        if (r.ok) toast.success(paused ? "Set resumed." : "Set paused. It will stop updating on your ad platforms.", { action: { label: "Undo", onClick: () => void setPaused(id, paused).then(() => router.refresh()) } }); else toast.error(r.error);
        router.refresh();
      })}>{paused ? "Resume" : "Pause"}</Button>
      {canDelete && (
        <Button type="button" variant="danger" disabled={pending} onClick={() => setConfirming(true)}>Delete</Button>
      )}
      <ConfirmDialog open={confirming} onClose={() => setConfirming(false)} danger busy={pending} title="Delete this product set?" confirmLabel="Yes, delete"
        description={`It has ${memberCount} products${platforms.length ? ` and will also be removed from ${platforms.join(" and ")}` : ""}. Ads using it there may stop delivering. This cannot be undone.`}
        onConfirm={() => start(async () => {
          const r = await deleteSet(id);
          if (!r.ok) { setConfirming(false); toast.error(r.error); return setErr(r.error); }
          toast.success("Product set deleted.");
          router.push("/catalog");
          router.refresh();
        })} />
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </div>
  );
}
