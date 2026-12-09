"use client";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, Link2, Plus, Store, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/format";
import type { FeedSummary, SourceKind } from "@/lib/feeds/types";
import { createFeed, deleteFeed } from "@/server/feeds/actions";

const KIND_LABEL: Record<SourceKind, string> = { SHOPIFY: "Shopify store", URL: "Feed link", CSV: "Uploaded file" };

export function FeedList({ feeds, stores, canEdit, canDelete }: { feeds: FeedSummary[]; stores: { id: string; name: string }[]; canEdit: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<SourceKind>(stores.length ? "SHOPIFY" : "URL");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [storeId, setStoreId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [del, setDel] = useState<FeedSummary | null>(null);
  const [delPending, startDel] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      if (kind === "CSV") {
        const file = fileRef.current?.files?.[0];
        if (!file) { setError("Choose a file to upload."); return; }
        const fd = new FormData();
        fd.set("name", name);
        fd.set("file", file);
        const res = await fetch("/catalog-manager/feeds/upload", { method: "POST", body: fd });
        const j = (await res.json().catch(() => null)) as { ok: boolean; id?: string; error?: string } | null;
        if (!j?.ok || !j.id) { setError(j?.error ?? "The upload failed. Try again."); return; }
        toast.success("File uploaded.");
        router.push(`/catalog-manager/feeds/${j.id}`);
        return;
      }
      const r = await createFeed({ name, sourceKind: kind, sourceRef: kind === "URL" ? url : storeId || undefined });
      if (!r.ok) { setError(r.error); return; }
      toast.success("Feed created.");
      router.push(`/catalog-manager/feeds/${r.id}`);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => { setOpen(true); setError(null); }} disabled={!canEdit}><Plus size={14} /> New feed</Button>
      </div>
      {feeds.length === 0 ? (
        <EmptyState icon={Boxes} title="No feeds yet" description="A feed is your product list prepared for Google or Meta. Start from your Shopify store, a feed link or a CSV file." actions={canEdit ? <Button onClick={() => setOpen(true)}><Plus size={14} /> Create your first feed</Button> : undefined} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {feeds.map((f) => (
            <li key={f.id} className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/catalog-manager/feeds/${f.id}`} className="block truncate text-base font-semibold hover:text-accent">{f.name}</Link>
                  <p className="truncate text-sm text-muted">{KIND_LABEL[f.sourceKind]} - {f.sourceLabel}</p>
                </div>
                <Badge tone={f.status === "ACTIVE" ? "success" : f.status === "ERROR" ? "danger" : "neutral"}>{f.status === "ACTIVE" ? "Ready" : f.status === "ERROR" ? "Problem" : "Not pulled yet"}</Badge>
              </div>
              <p className="mt-2 text-sm text-muted" suppressHydrationWarning>{f.lastRowCount != null ? `${f.lastRowCount.toLocaleString("en-IN")} products` : "No products pulled yet"}{f.lastFetchAt ? `, pulled ${timeAgo(f.lastFetchAt)}` : ""}</p>
              <div className="mt-3 flex items-center gap-2">
                <Link href={`/catalog-manager/feeds/${f.id}`} className={buttonClass("secondary")}>Open</Link>
                <Link href={`/catalog-manager/mapping?feed=${f.id}`} className={buttonClass("ghost")}>Mapping</Link>
                {canDelete && <Button variant="ghost" aria-label={`Delete ${f.name}`} onClick={() => setDel(f)}><Trash2 size={14} /></Button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title="New feed" description="Step 1 of 3: where should we get your products?">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label className="block text-sm"><span className="mb-1 block font-medium">Feed name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Main store - Google" maxLength={80} required />
          </label>
          <div role="radiogroup" aria-label="Source" className="grid grid-cols-3 gap-2">
            {([["SHOPIFY", "Shopify", Store], ["URL", "Feed link", Link2], ["CSV", "CSV file", Upload]] as const).map(([k, l, Icon]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-3 text-sm ${kind === k ? "border-accent bg-accent/10 text-fg" : "border-border text-muted hover:bg-surface2"}`}>
                <Icon size={16} />{l}
              </button>
            ))}
          </div>
          {kind === "SHOPIFY" && (stores.length ? (
            <label className="block text-sm"><span className="mb-1 block font-medium">Store</span>
              <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                <option value="">All connected stores</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </label>
          ) : <p className="rounded-lg bg-surface2 p-3 text-sm text-muted">No Shopify store is connected yet. Connect one under Integrations, or use a feed link or CSV file.</p>)}
          {kind === "URL" && (
            <label className="block text-sm"><span className="mb-1 block font-medium">Feed link</span>
              <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/feed.csv" required />
              <span className="mt-1 block text-xs text-muted">CSV, TSV, XML (Google or RSS) or JSON. Up to 10 MB. Private network addresses are blocked.</span>
            </label>
          )}
          {kind === "CSV" && (
            <label className="block text-sm"><span className="mb-1 block font-medium">File</span>
              <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,.xml,.json,text/csv,application/json,text/xml" className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-border file:bg-card file:px-3 file:py-2 file:text-sm" />
              <span className="mt-1 block text-xs text-muted">Up to 5 MB.</span>
            </label>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || (kind === "SHOPIFY" && stores.length === 0)}>{busy ? "Creating..." : "Create and continue"}</Button>
          </div>
        </form>
      </Dialog>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title="Delete this feed?" description={del ? `"${del.name}" and its filters, mappings, rules and logs will be removed. Your Shopify products and ad accounts are not affected.` : undefined} confirmLabel="Delete feed" danger busy={delPending}
        onConfirm={() => startDel(async () => { if (!del) return; const r = await deleteFeed(del.id); if (r.ok) { toast.success("Feed deleted."); setDel(null); router.refresh(); } else toast.error(r.error); })} />
    </div>
  );
}
