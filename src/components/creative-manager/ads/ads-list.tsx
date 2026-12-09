"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImageIcon, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";
import {
  GROUP_LABEL, STATUS_LABEL, cpc, ctr, groupCounts, matches, roas, statusCounts,
  type AdFilters, type AdGroup, type AdListRow, type StatusTab,
} from "@/server/creative-manager/ads-model";
import { setAdStatusAction, updateAdAction, type AdEdit } from "@/server/creative-manager/ads-actions";
import { BulkEditDialog } from "./bulk-edit-dialog";

const STATUS_ORDER: StatusTab[] = ["all", "active", "paused", "pending", "rejected", "archived"];
const KIND_LABEL: Record<string, string> = { IMAGE: "Image", VIDEO: "Video", CAROUSEL: "Carousel", CATALOG: "Catalogue" };

function Thumb({ url, name }: { url: string | null; name: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- ad thumbnails come from the ad platform CDN
    <img src={url} alt={name} loading="lazy" className="h-10 w-10 rounded bg-surface2 object-cover" />
  ) : (
    <span className="flex h-10 w-10 items-center justify-center rounded bg-surface2 text-muted" role="img" aria-label="No preview available"><ImageIcon size={16} /></span>
  );
}

/** Text cell that becomes an input in Quick Ad Update mode and saves on blur / Enter. */
function QuickCell({ row, field, value, onSave }: { row: AdListRow; field: keyof AdEdit; value: string; onSave: (r: AdListRow, f: keyof AdEdit, v: string) => Promise<boolean> }) {
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  const commit = async () => {
    if (v === value || busy) return;
    setBusy(true);
    const ok = await onSave(row, field, v);
    setBusy(false);
    if (!ok) setV(value);
  };
  return (
    <input
      value={v}
      disabled={!row.canWrite || busy}
      title={row.canWrite ? undefined : "Editing ads on a live ad account is not connected yet."}
      aria-label={`${field} for ${row.name}`}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className="w-40 rounded border border-border bg-card px-2 py-1 text-sm disabled:opacity-60"
    />
  );
}

export function AdsList({ rows, canEdit }: { rows: AdListRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [local, setLocal] = useState<Record<string, Partial<AdListRow>>>({});
  const [group, setGroup] = useState<AdGroup>("custom");
  const [status, setStatus] = useState<StatusTab>("all");
  const [kind, setKind] = useState("");
  const [duration, setDuration] = useState<AdFilters["duration"]>("");
  const [platform, setPlatform] = useState("");
  const [roasBand, setRoasBand] = useState<AdFilters["roas"]>("");
  const [quick, setQuick] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkEdit, setBulkEdit] = useState(false);
  const [bulkCreate, setBulkCreate] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);

  const merged = useMemo(() => rows.map((r) => ({ ...r, ...local[r.id] })), [rows, local]);
  const groupRows = useMemo(() => merged.filter((r) => matches(r, { group, kind, duration, platform, roas: roasBand }, now)), [merged, group, kind, duration, platform, roasBand, now]);
  const counts = useMemo(() => statusCounts(groupRows), [groupRows]);
  const gCounts = useMemo(() => groupCounts(merged), [merged]);
  const shown = useMemo(() => groupRows.filter((r) => matches(r, { status }, now)), [groupRows, status, now]);

  const patch = (id: string, p: Partial<AdListRow>) => setLocal((l) => ({ ...l, [id]: { ...l[id], ...p } }));

  const toggle = async (r: AdListRow, on: boolean) => {
    const next = on ? "ACTIVE" : "PAUSED";
    setBusyId(r.id);
    const res = await setAdStatusAction(r.id, next);
    setBusyId(null);
    if (res.ok) { patch(r.id, { status: next }); toast.success(`${r.name} is now ${on ? "active" : "paused"}.${res.note ? ` ${res.note}.` : ""}`); }
    else toast.error(res.error ?? "Could not change this ad.");
  };

  const saveField = async (r: AdListRow, f: keyof AdEdit, v: string) => {
    const res = await updateAdAction(r.id, { [f]: v });
    if (!res.ok) { toast.error(res.error ?? "Could not save."); return false; }
    patch(r.id, f === "name" ? { name: v.trim() } : { [f]: v.trim() } as Partial<AdListRow>);
    toast.success(`Saved.${res.note ? ` ${res.note}` : ""}`);
    return true;
  };

  const columns = useMemo<DataColumn<AdListRow>[]>(() => {
    const q = (id: keyof AdEdit & keyof AdListRow, header: string, extra: Partial<DataColumn<AdListRow>> = {}): DataColumn<AdListRow> => ({
      id, header, accessor: (r) => r[id] as string | null, align: "left", format: "text", sortable: true, defaultVisible: quick,
      render: (r) => quick && canEdit
        ? <QuickCell key={`${r.id}-${r[id] ?? ""}`} row={r} field={id} value={(r[id] as string | null) ?? ""} onSave={saveField} />
        : <span className="block max-w-[14rem] truncate">{(r[id] as string | null) ?? "-"}</span>,
      ...extra,
    });
    return [
      { id: "thumb", header: "Preview", accessor: () => null, render: (r) => <Thumb url={r.thumbnailUrl} name={r.name} /> },
      {
        id: "name", header: "Ad", accessor: (r) => r.name, align: "left", sortable: true,
        render: (r) => quick && canEdit ? <QuickCell key={`${r.id}-${r.name}`} row={r} field="name" value={r.name} onSave={saveField} />
          : <div className="min-w-[10rem]"><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{r.campaignName}</div></div>,
      },
      {
        id: "status", header: "On / off", accessor: (r) => r.status, align: "left", sortable: true,
        render: (r) => r.status === "ACTIVE" || r.status === "PAUSED" ? (
          <div className="flex items-center gap-2">
            <Switch checked={r.status === "ACTIVE"} disabled={!canEdit || busyId === r.id} label={`${r.status === "ACTIVE" ? "Pause" : "Turn on"} ${r.name}`} onChange={(v) => void toggle(r, v)} />
            {!r.canWrite && <span className="text-xs text-muted">Read-only</span>}
          </div>
        ) : <Badge tone={r.status === "DISAPPROVED" ? "danger" : "neutral"}>{r.status === "PENDING_REVIEW" ? "In review" : r.status === "DISAPPROVED" ? "Rejected" : r.status === "ARCHIVED" ? "Archived" : "Not synced"}</Badge>,
      },
      { id: "format", header: "Format", accessor: (r) => KIND_LABEL[r.kind ?? "IMAGE"] ?? r.kind, align: "left", sortable: true, format: "text", defaultVisible: false },
      { id: "spend", header: "Spend", accessor: (r) => r.spend, format: "inr", sortable: true },
      { id: "impressions", header: "Impressions", accessor: (r) => r.impressions, format: "number", compact: true, sortable: true },
      { id: "ctr", header: "CTR", accessor: (r) => ctr(r), format: "percent", ratio: true, sortable: true },
      { id: "cpc", header: "CPC", accessor: (r) => cpc(r), format: "inr", sortable: true },
      { id: "roas", header: "ROAS", accessor: (r) => roas(r), format: "multiplier", sortable: true },
      q("primaryText", "Primary text"), q("headline", "Headline"), q("cta", "CTA"), q("landingUrl", "Landing URL"),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toggle/saveField only use stable setters
  }, [quick, canEdit, busyId]);

  const selectedRows = shown.filter((r) => picked.has(r.id));
  const tabItems = STATUS_ORDER.map((s) => ({ id: s, label: <span>{STATUS_LABEL[s]} <span className="text-muted">({counts[s]})</span></span> }));
  const groupItems = (Object.keys(GROUP_LABEL) as AdGroup[]).map((g) => ({ id: g, label: <span>{GROUP_LABEL[g]} <span className="text-muted">({gCounts[g]})</span></span> }));
  const syncNote = counts.pending + counts.rejected === 0 && rows.length > 0;

  return (
    <div className="space-y-3">
      <Tabs items={groupItems} value={group} onChange={(v) => { setGroup(v as AdGroup); setPicked(new Set()); }} label="Ad type" />
      <p className="text-xs text-muted">
        Custom = single image or video ads you made. Smart = carousel ads the platform arranges. Dynamic = ads built from your product catalogue.
      </p>
      <Tabs items={tabItems} value={status} onChange={(v) => { setStatus(v as StatusTab); setPicked(new Set()); }} label="Ad status" />
      {syncNote && <p className="text-xs text-muted">Pending and Rejected show 0 until your ad platform reports ads in review or disapproved.</p>}

      <DataTable
        id="creative-manager-ads"
        columns={columns}
        rows={shown}
        rowKey={(r) => r.id}
        caption="Ads with performance for the selected date range"
        searchable
        searchPlaceholder="Search ads or campaigns"
        selectable={canEdit}
        selectedKeys={picked}
        onSelectionChange={setPicked}
        exportName="ads"
        emptyTitle="No ads here"
        emptyDescription={rows.length === 0 ? "Connect an ad account or load demo data, then your ads appear here." : "Try another tab or clear a filter."}
        filterChips={
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Ad format" value={kind} onChange={(e) => setKind(e.target.value)} className="w-auto">
              <option value="">Any format</option><option value="IMAGE">Image</option><option value="VIDEO">Video</option><option value="CAROUSEL">Carousel</option><option value="CATALOG">Catalogue</option>
            </Select>
            <Select aria-label="Ad age" value={duration} onChange={(e) => setDuration(e.target.value as AdFilters["duration"])} className="w-auto">
              <option value="">Any age</option><option value="new">Under 7 days</option><option value="month">7 to 30 days</option><option value="quarter">30 to 90 days</option><option value="old">Over 90 days</option>
            </Select>
            <Select aria-label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-auto">
              <option value="">All platforms</option><option value="META">Meta</option><option value="GOOGLE">Google</option>
            </Select>
            <Select aria-label="ROAS" value={roasBand} onChange={(e) => setRoasBand(e.target.value as AdFilters["roas"])} className="w-auto">
              <option value="">Any ROAS</option><option value="below1">Below 1x</option><option value="1to2">1x to 2x</option><option value="above2">2x and above</option>
            </Select>
          </div>
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm"><Pencil size={14} aria-hidden /> Quick Ad Update
              <Switch checked={quick} onChange={setQuick} label="Quick Ad Update mode" disabled={!canEdit} />
            </label>
            <Button variant="secondary" disabled={!canEdit || selectedRows.length === 0} title={selectedRows.length === 0 ? "Select ads in the table first" : undefined} onClick={() => setBulkEdit(true)}>
              Bulk Edit{selectedRows.length ? ` (${selectedRows.length})` : ""}
            </Button>
            <Button onClick={() => setBulkCreate(true)}><Plus size={14} aria-hidden /> Bulk Create <Badge tone="soon" className="ml-1">Soon</Badge></Button>
          </div>
        }
      />
      {quick && <p className="text-xs text-muted">Quick Ad Update: edit a cell, then press Enter or click away to save. Changes are saved and logged for demo data only. On live ad accounts these cells stay locked until that connection is ready. Text, headline, CTA and link belong to the creative, so ads sharing it change together.</p>}

      <BulkEditDialog
        open={bulkEdit}
        rows={selectedRows}
        onClose={() => setBulkEdit(false)}
        onDone={() => { setBulkEdit(false); setPicked(new Set()); setLocal({}); start(() => router.refresh()); }}
      />
      <Dialog open={bulkCreate} onClose={() => setBulkCreate(false)} title="Bulk Create is coming soon" description="Creating many ads from a spreadsheet is not ready yet. For now, build ads one campaign at a time in the studios.">
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/meta-ads" className={buttonClass("secondary")}>Meta Ads studio</Link>
          <Link href="/google-ads" className={buttonClass("secondary")}>Google Ads studio</Link>
          <Button variant="secondary" onClick={() => setBulkCreate(false)}>Close</Button>
        </div>
      </Dialog>
    </div>
  );
}
