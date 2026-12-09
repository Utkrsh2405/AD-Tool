"use client";
import { RefreshCw } from "lucide-react";
import { Popover } from "@/components/dashboard/popover";
import { timeAgo, formatNumberIndian } from "@/lib/format";
import type { SyncStatusData } from "@/server/analytics/dashboard-widgets";

const IST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** Catalog sync status popover. Pass data from loadSyncStatus(). Mountable in any header. */
export function SyncStatus({ data }: { data: SyncStatusData }) {
  const last = data.lastSyncAt ? new Date(data.lastSyncAt) : null;
  return (
    <Popover label="Catalog sync status" align="right" trigger={<><RefreshCw size={14} aria-hidden="true" /><span className="hidden sm:inline">{last ? `Synced ${timeAgo(last)}` : "Not synced yet"}</span></>}>
      {() => (
        <div className="space-y-3 text-sm">
          <h2 className="font-medium">Catalog sync</h2>
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-3"><dt className="text-muted">Last sync</dt><dd className="text-right tabular-nums">{last ? `${IST.format(last)} IST` : "Never"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Products now</dt><dd className="tabular-nums">{formatNumberIndian(data.productCount)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Before last sync</dt><dd className="tabular-nums">{data.before === null ? "Not tracked yet" : formatNumberIndian(data.before)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Change</dt><dd className="tabular-nums">{data.changePct === null ? "–" : `${data.changePct > 0 ? "+" : ""}${data.changePct}%`}</dd></div>
          </dl>
          {data.sources.length > 0 && (
            <ul className="space-y-1 border-t border-border pt-2 text-xs">
              {data.sources.map((s) => <li key={s.label} className="flex justify-between"><span>{s.label}</span><span className="text-muted">{timeAgo(s.at)}</span></li>)}
            </ul>
          )}
          <p className="text-xs text-muted">{data.frequency}</p>
        </div>
      )}
    </Popover>
  );
}
