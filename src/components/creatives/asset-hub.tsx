"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ImageIcon, LayoutGrid, List, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { aspectWarning, nearestRatio } from "./aspect";
import { AssetThumb } from "./asset-thumb";
import { renameAssetAction } from "./actions";
import { Uploader } from "./uploader";
import { makeSampleImages } from "./sample-images";
import type { AssetView } from "@/components/launcher/state";

export type HubAsset = AssetView & { usage: number };

export function AssetHub({ assets, canEdit, isAdmin = false }: { assets: HubAsset[]; canEdit: boolean; isAdmin?: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<HubAsset | null>(null);
  const [askDelete, setAskDelete] = useState<HubAsset[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => start(() => router.refresh());
  const [sampling, setSampling] = useState(false);
  const addSamples = async () => {
    setSampling(true);
    try {
      const files = await makeSampleImages();
      let ok = 0;
      for (const f of files) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("/api/assets", { method: "POST", body: fd });
        if (res.ok) ok++;
      }
      if (ok) { toast.success(`${ok} sample images added.`); refresh(); } else toast.error("Could not add sample images.");
    } finally { setSampling(false); }
  };

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = assets.filter((a) => picked.has(a.id));
  const usedCount = (list: HubAsset[]) => list.filter((a) => a.usage > 0).length;

  const doDelete = async () => {
    if (!askDelete) return;
    setDeleting(true);
    let ok = 0, forbidden = false;
    for (const a of askDelete) {
      const res = await fetch(`/api/assets?id=${encodeURIComponent(a.id)}`, { method: "DELETE" });
      if (res.ok) ok++; else if (res.status === 403) forbidden = true;
    }
    setDeleting(false); setAskDelete(null); setPicked(new Set());
    if (ok) toast.success(`${ok} file${ok > 1 ? "s" : ""} deleted.`);
    if (ok < askDelete.length) toast.error(forbidden ? "Only admins can delete files." : "Some files could not be deleted. Please try again.");
    if (ok) refresh();
  };
  const rename = async (id: string) => {
    const r = await renameAssetAction(id, name);
    if (r.ok) { toast.success("File renamed."); setEditing(null); refresh(); } else toast.error(r.error ?? "Could not rename.");
  };
  const renameForm = (a: HubAsset) => (
    <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void rename(a.id); }}>
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} aria-label="New file name" className="py-1" />
      <Button type="submit" variant="secondary" className="px-2 py-1">Save</Button>
    </form>
  );
  const actions = (a: HubAsset) => canEdit && (
    <div className="flex gap-3 text-xs">
      <button type="button" className="text-accent hover:underline" onClick={() => { setEditing(a.id); setName(a.name); }}>Rename</button>
      {isAdmin && <button type="button" className="text-danger hover:underline" onClick={() => setAskDelete([a])}>Delete</button>}
    </div>
  );
  const select = (a: HubAsset) => isAdmin && (
    <button type="button" role="checkbox" aria-checked={picked.has(a.id)} aria-label={`Select ${a.name}`} onClick={() => toggle(a.id)}
      className={cn("flex h-6 w-6 items-center justify-center rounded-md border shadow-sm transition-colors", picked.has(a.id) ? "border-accent bg-accent text-accentFg" : "border-border bg-card text-transparent hover:text-muted")}>
      <Check size={14} />
    </button>
  );

  return (
    <div className="space-y-5">
      {canEdit ? <Uploader onUploaded={refresh} /> : <p className="text-sm text-muted">You can view files but not upload. Ask a marketer or admin.</p>}

      {assets.length === 0 ? (
        <EmptyState icon={ImageIcon} title="No files yet" description="Upload your product photos and videos once, then reuse them in every Meta and Google campaign. Drag them into the box above, or try a few sample images first."
          actions={canEdit && <Button variant="secondary" disabled={sampling} onClick={() => void addSamples()}>{sampling ? "Adding..." : "Add sample images"}</Button>} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted" aria-live="polite">{assets.length} file{assets.length > 1 ? "s" : ""}{picked.size > 0 && <> , {picked.size} selected</>}</p>
            <div className="flex items-center gap-2">
              {picked.size > 0 && isAdmin && (
                <>
                  <Button variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
                  <Button variant="danger" onClick={() => setAskDelete(chosen)}><Trash2 size={14} className="mr-1.5" />Delete {picked.size}</Button>
                </>
              )}
              <div role="group" aria-label="View" className="inline-flex overflow-hidden rounded-lg border border-border">
                {([["grid", LayoutGrid, "Grid"], ["list", List, "List"]] as const).map(([k, Icon, label]) => (
                  <button key={k} type="button" aria-pressed={view === k} aria-label={`${label} view`} onClick={() => setView(k)}
                    className={cn("px-2.5 py-1.5 transition-colors", view === k ? "bg-accent text-accentFg" : "hover:bg-surface2")}><Icon size={15} /></button>
                ))}
              </div>
            </div>
          </div>

          {view === "grid" ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {assets.map((a) => {
                const warn = aspectWarning(a.width, a.height, a.kind);
                const ratio = nearestRatio(a.width, a.height);
                return (
                  <li key={a.id} className={cn("group overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md", picked.has(a.id) ? "border-accent" : "border-border")}>
                    <div className="relative">
                      <button type="button" onClick={() => setPreview(a)} aria-label={`Preview ${a.name}`} className="block w-full">
                        <AssetThumb kind={a.kind} url={a.url} name={a.name} className="aspect-square w-full" />
                      </button>
                      <div className={cn("absolute left-2 top-2 transition-opacity", picked.has(a.id) ? "opacity-100" : "opacity-100 sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100")}>{select(a)}</div>
                    </div>
                    <div className="space-y-1.5 p-2.5 text-xs">
                      {editing === a.id ? renameForm(a) : <p className="truncate text-sm font-medium" title={a.name}>{a.name}</p>}
                      <div className="flex flex-wrap gap-1">
                        <Badge>{a.kind === "VIDEO" ? "Video" : "Image"}</Badge>
                        {ratio && <Badge>{ratio}</Badge>}
                        <Badge tone={a.usage ? "success" : "neutral"}>{a.usage ? `Used in ${a.usage}` : "Not used yet"}</Badge>
                      </div>
                      {a.width && a.height && <p className="text-muted">{a.width} x {a.height}</p>}
                      {warn && <p className="text-warning">{warn}</p>}
                      {actions(a)}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {assets.map((a) => (
                <li key={a.id} className={cn("flex items-center gap-3 p-2.5 transition-colors hover:bg-surface2/60", picked.has(a.id) && "bg-accent/5")}>
                  {select(a)}
                  <button type="button" onClick={() => setPreview(a)} aria-label={`Preview ${a.name}`} className="shrink-0">
                    <AssetThumb kind={a.kind} url={a.url} name={a.name} className="h-12 w-12 rounded-lg" />
                  </button>
                  <div className="min-w-0 flex-1 text-sm">
                    {editing === a.id ? renameForm(a) : <p className="truncate font-medium" title={a.name}>{a.name}</p>}
                    <p className="text-xs text-muted">{a.kind === "VIDEO" ? "Video" : "Image"}{a.width && a.height ? ` , ${a.width} x ${a.height}` : ""}{nearestRatio(a.width, a.height) ? ` , ${nearestRatio(a.width, a.height)}` : ""}</p>
                  </div>
                  <Badge tone={a.usage ? "success" : "neutral"} className="hidden sm:inline-flex">{a.usage ? `Used in ${a.usage}` : "Not used yet"}</Badge>
                  {actions(a)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Dialog open={!!preview} onClose={() => setPreview(null)} title={preview?.name ?? "Preview"} className="max-w-3xl"
        description={preview ? `${preview.kind === "VIDEO" ? "Video" : "Image"}${preview.width && preview.height ? `, ${preview.width} x ${preview.height}` : ""}` : undefined}>
        {preview && (preview.kind === "VIDEO"
          ? <video src={preview.url} controls className="max-h-[70vh] w-full rounded-lg bg-surface2" />
          // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset from our own storage route
          : <img src={preview.url} alt={preview.name} className="mx-auto max-h-[70vh] rounded-lg object-contain" />)}
      </Dialog>
      <ConfirmDialog open={!!askDelete} onClose={() => setAskDelete(null)} onConfirm={() => void doDelete()} danger busy={deleting}
        title={askDelete && askDelete.length > 1 ? `Delete ${askDelete.length} files?` : `Delete "${askDelete?.[0]?.name ?? ""}"?`}
        description={askDelete && `This cannot be undone.${usedCount(askDelete) ? ` ${usedCount(askDelete)} of them ${usedCount(askDelete) > 1 ? "are" : "is"} used in campaign drafts, which will lose the file.` : ""}`}
        confirmLabel="Delete" />
    </div>
  );
}
