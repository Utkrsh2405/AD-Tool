"use client";
import { useEffect, useState } from "react";
import { RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { SimulatedBadge, SizeMeter, sizeTier } from "@/components/studio";
import { Users } from "lucide-react";
import { formatNumberIndian, timeAgo } from "@/lib/format";
import { deleteAudienceAction, listAudiences } from "@/server/meta-studio/audiences";
import type { AudienceRow } from "@/server/meta-studio/types";
import { KIND_HELP, KIND_LABEL, STATUS_LABEL, STATUS_TONE } from "./audience-meta";
import { useLoad } from "./use-load";

export function AudienceList({ accountId, canAdmin, onCreate, reloadKey }: { accountId: string; canAdmin: boolean; onCreate: () => void; reloadKey: number }) {
  const { data, error, loading, reload } = useLoad(() => listAudiences(accountId), [accountId, reloadKey]);
  const [del, setDel] = useState<AudienceRow | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = data?.rows ?? [];
  const building = rows.some((r) => r.status === "BUILDING");

  useEffect(() => {
    if (!building) return;
    const t = window.setInterval(() => { void reload(true); }, 20_000);
    return () => window.clearInterval(t);
  }, [building, reload]);

  async function remove() {
    if (!del) return;
    setBusy(true);
    const r = await deleteAudienceAction(accountId, del.externalId);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(`Deleted "${del.name}".`);
    setDel(null);
    void reload(true);
  }

  if (loading && !data) return <div className="space-y-3" aria-busy="true" aria-label="Loading audiences">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (error && !data) return <Card className="p-4 text-sm" role="alert">{error} <Button variant="secondary" className="ml-2" onClick={() => void reload(false)}>Try again</Button></Card>;

  return (
    <div className="space-y-3">
      {data?.warning && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">{data.warning}</p>}
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">{rows.length} audience{rows.length === 1 ? "" : "s"}{building ? ". Some are still building and refresh by themselves." : "."}</p>
        <Button variant="secondary" onClick={() => { void reload(true); toast.info("Refreshing."); }} aria-label="Refresh audiences"><RefreshCw size={14} aria-hidden /> Refresh</Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Users} title="No audiences yet" description="An audience is a group of people you want your ads to reach. Start with your existing customers." actions={<Button onClick={onCreate}>Create an audience</Button>} />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const size = r.sizeUpper ?? r.sizeLower;
            return (
              <li key={r.key}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={r.name}>{r.name}</p>
                      <p className="text-xs text-muted" title={KIND_HELP[r.kind]}>{KIND_LABEL[r.kind] ?? r.kind}{r.retentionDays ? ` · last ${r.retentionDays} days` : ""}{r.sourceName ? ` · from "${r.sourceName}"` : ""}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                      {r.simulated && <SimulatedBadge />}
                      {canAdmin && <Button variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDel(r)}><Trash2 size={14} aria-hidden /></Button>}
                    </div>
                  </div>
                  {size !== undefined && r.status !== "BUILDING" ? (
                    <div>
                    <SizeMeter className="mt-3" tier={sizeTier(size, 1000)} lower={r.sizeLower !== r.sizeUpper ? r.sizeLower : undefined} upper={r.sizeLower !== r.sizeUpper ? r.sizeUpper : undefined} />
                    <p className="mt-1 text-xs text-muted">About {formatNumberIndian(size)} people</p>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-muted">{r.statusText}</p>
                  )}
                  {r.status !== "READY" && size !== undefined && r.status !== "BUILDING" && <p className="mt-1 text-xs text-muted">{r.statusText}</p>}
                  <p className="mt-2 text-xs text-muted">Updated {timeAgo(r.updatedAt)}</p>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} busy={busy} danger confirmLabel="Delete audience" title="Delete this audience?"
        description={del ? `"${del.name}" will be removed from ${del.simulated ? "AdPilot" : "Meta"}. Campaigns using it may stop reaching these people. This cannot be undone.` : ""} />
    </div>
  );
}
