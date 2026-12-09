"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, ImageIcon, Plus, Sparkles, Trash2, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { Uploader } from "@/components/creatives/uploader";
import type { AssetView } from "@/server/creatives/assets";
import { deleteCreativeAsset } from "@/server/creatives/actions";
import { duplicateAssetAction } from "@/server/creative-manager/asset-actions";

type Filter = "all" | "IMAGE" | "VIDEO";

function Tile({ a, canEdit, isAdmin, busy, onCopy, onDelete }: { a: AssetView; canEdit: boolean; isAdmin: boolean; busy: boolean; onCopy: () => void; onDelete: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <li className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="relative aspect-square bg-surface2">
        {!loaded && <Skeleton className="absolute inset-0 h-full w-full rounded-none" />}
        {a.kind === "VIDEO" ? (
          <video src={a.url} muted preload="metadata" aria-label={a.name} onLoadedMetadata={() => setLoaded(true)} onError={() => setLoaded(true)} className="h-full w-full object-cover" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset served from our own storage route
          <img src={a.url} alt={a.name} loading="lazy" onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} className="h-full w-full object-cover" />
        )}
        <Badge className="absolute left-2 top-2 bg-card/90">{a.kind === "VIDEO" ? <Video size={12} className="mr-1" aria-hidden /> : <ImageIcon size={12} className="mr-1" aria-hidden />}{a.kind === "VIDEO" ? "Video" : "Image"}</Badge>
      </div>
      <div className="space-y-1 p-2">
        <p className="truncate text-sm font-medium" title={a.name}>{a.name}</p>
        <p className="text-xs text-muted">
          {a.width && a.height ? `${a.width}x${a.height}` : "Size unknown"}{a.aspect ? ` (${a.aspect})` : ""} · {a.usageCount > 0 ? `Used in ${a.usageCount} draft${a.usageCount === 1 ? "" : "s"}` : "Not used yet"}
        </p>
        {a.aspectWarning && <p className="text-xs text-warning">{a.aspectWarning}</p>}
        <div className="flex gap-1 pt-1">
          <Button variant="secondary" disabled={!canEdit || busy} onClick={onCopy} aria-label={`Make a copy of ${a.name}`}><Copy size={14} aria-hidden /> Copy</Button>
          <Button variant="secondary" disabled={!isAdmin || busy} onClick={onDelete} aria-label={`Delete ${a.name}`} title={isAdmin ? undefined : "Only admins can delete files."}><Trash2 size={14} aria-hidden /></Button>
        </div>
      </div>
    </li>
  );
}

export function AssetLibrary({ assets, canEdit, isAdmin }: { assets: AssetView[]; canEdit: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [askDelete, setAskDelete] = useState<AssetView | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => ({ all: assets.length, IMAGE: assets.filter((a) => a.kind === "IMAGE").length, VIDEO: assets.filter((a) => a.kind === "VIDEO").length }), [assets]);
  const shown = useMemo(() => assets.filter((a) => (filter === "all" || a.kind === filter) && a.name.toLowerCase().includes(q.trim().toLowerCase())), [assets, filter, q]);
  const refresh = () => start(() => router.refresh());

  const copy = async (a: AssetView) => {
    setBusyId(a.id);
    const r = await duplicateAssetAction(a.id);
    setBusyId(null);
    if (r.ok) { toast.success(`Copied ${a.name}.`); refresh(); } else toast.error(r.error ?? "Could not copy this file.");
  };
  const del = async () => {
    if (!askDelete) return;
    setBusyId(askDelete.id);
    const r = await deleteCreativeAsset(askDelete.id);
    setBusyId(null); setAskDelete(null);
    if (r.ok) { toast.success("File deleted."); refresh(); } else toast.error(r.error ?? "Could not delete this file.");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" aria-label="Search media by name" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setCreateOpen(true)}><Sparkles size={14} aria-hidden /> Create Media <Badge tone="soon" className="ml-1">Soon</Badge></Button>
          <Button disabled={!canEdit} title={canEdit ? undefined : "You need Marketer access to upload files."} onClick={() => setAddOpen(true)}><Plus size={14} aria-hidden /> Add Media</Button>
        </div>
      </div>
      <Tabs label="Media type" value={filter} onChange={(v) => setFilter(v as Filter)} items={[
        { id: "all", label: `All (${counts.all})` }, { id: "IMAGE", label: `Images (${counts.IMAGE})` }, { id: "VIDEO", label: `Videos (${counts.VIDEO})` },
      ]} />
      {shown.length === 0 ? (
        <EmptyState icon={ImageIcon} title={assets.length === 0 ? "No media yet" : "Nothing matches"} description={assets.length === 0 ? "Add images or videos once and reuse them in every ad." : "Try a different search or tab."}
          actions={assets.length === 0 && canEdit ? <Button onClick={() => setAddOpen(true)}>Add Media</Button> : undefined} />
      ) : (
        <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 ${pending ? "opacity-70" : ""}`} aria-label="Media files">
          {shown.map((a) => <Tile key={a.id} a={a} canEdit={canEdit} isAdmin={isAdmin} busy={busyId === a.id} onCopy={() => void copy(a)} onDelete={() => setAskDelete(a)} />)}
        </ul>
      )}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add Media" description="Upload images or videos from your computer." className="max-w-lg">
        <Uploader onUploaded={refresh} />
      </Dialog>
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Media is coming soon" description="Making images and videos with AI is not available yet. For now, upload your own files with Add Media.">
        <div className="flex justify-end"><Button variant="secondary" onClick={() => setCreateOpen(false)}>Close</Button></div>
      </Dialog>
      <ConfirmDialog open={!!askDelete} onClose={() => setAskDelete(null)} onConfirm={() => void del()} danger busy={busyId !== null}
        title="Delete this file?" description={askDelete ? `${askDelete.name} will be removed for good. Files used in saved campaigns cannot be deleted.` : undefined} confirmLabel="Delete" />
    </div>
  );
}
