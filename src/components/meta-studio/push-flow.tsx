"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { DataTableLite, Field, PreviewConfirm, SimulatedBadge } from "@/components/studio";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { listProductsAction, pollPushAction, previewPushAction, retryFailedAction, runPushAction } from "@/server/meta-studio/catalogs";
import type { CatalogView, ProductPickRow, PushPreviewItem, PushRunView } from "@/server/meta-studio/types";

type Mode = "CREATE" | "UPDATE" | "DELETE";
const MODE_HELP: Record<Mode, string> = {
  CREATE: "Add these products to your catalog (or refresh them if they are already there).",
  UPDATE: "Only change price, stock and details of products already in the catalog.",
  DELETE: "Remove these products from your catalog. Ads using them stop showing them.",
};
interface Preview { runId: string; items: PushPreviewItem[]; total: number; warningCount: number; notFound: string[]; truncated: boolean; simulated: boolean }

export function ErrorTable({ errors }: { errors: { retailerId?: string; message: string }[] }) {
  if (errors.length === 0) return null;
  return <DataTableLite caption="Items that failed and why" rows={errors} rowKey={(e) => `${e.retailerId}-${e.message}`} columns={[
    { key: "id", header: "Item", render: (e) => <span className="break-all font-mono text-xs">{e.retailerId ?? "-"}</span> },
    { key: "why", header: "What went wrong", render: (e) => e.message },
  ]} />;
}

function ProductPicker({ accountId, selected, onChange, suggestions }: { accountId: string; selected: string[]; onChange: (ids: string[]) => void; suggestions: { collections: string[]; tags: string[] } }) {
  const [q, setQ] = useState(""); const [collection, setCollection] = useState(""); const [tag, setTag] = useState("");
  const [minP, setMinP] = useState(""); const [maxP, setMaxP] = useState(""); const [stock, setStock] = useState<"any" | "in" | "out">("any");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: ProductPickRow[]; total: number; pageSize: number } | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => { setPage(0); }, [q, collection, tag, minP, maxP, stock]);
  useEffect(() => {
    const my = ++seq.current; setLoading(true);
    const t = window.setTimeout(async () => {
      const r = await listProductsAction(accountId, { q: q || undefined, collection: collection || undefined, tag: tag || undefined, minPrice: minP ? Number(minP) : undefined, maxPrice: maxP ? Number(maxP) : undefined, stock, page }).catch(() => null);
      if (my !== seq.current) return;
      setLoading(false);
      if (!r) { setError("Could not load products."); return; }
      if (r.ok) { setData(r.data); setError(null); } else setError(r.error);
    }, 250);
    return () => window.clearTimeout(t);
  }, [accountId, q, collection, tag, minP, maxP, stock, page]);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const rows = data?.rows ?? [];
  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Search name or SKU" htmlFor="pp-q"><Input id="pp-q" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Collection" htmlFor="pp-col"><Select id="pp-col" value={collection} onChange={(e) => setCollection(e.target.value)}><option value="">Any</option>{suggestions.collections.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Tag" htmlFor="pp-tag"><Select id="pp-tag" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Any</option>{suggestions.tags.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Lowest price (Rs)" htmlFor="pp-min"><Input id="pp-min" inputMode="numeric" value={minP} onChange={(e) => setMinP(e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Highest price (Rs)" htmlFor="pp-max"><Input id="pp-max" inputMode="numeric" value={maxP} onChange={(e) => setMaxP(e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label="Stock" htmlFor="pp-stock"><Select id="pp-stock" value={stock} onChange={(e) => setStock(e.target.value as typeof stock)}><option value="any">In and out of stock</option><option value="in">In stock</option><option value="out">Out of stock</option></Select></Field>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="overflow-hidden rounded-lg border border-border" aria-busy={loading}>
        <div className="flex items-center gap-3 border-b border-border bg-surface2 px-3 py-2 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={allOnPage} onChange={() => onChange(allOnPage ? selected.filter((id) => !rows.some((r) => r.id === id)) : [...new Set([...selected, ...rows.map((r) => r.id)])])} /> Select this page</label>
          <span className="ml-auto text-muted">{formatNumberIndian(selected.length)} selected{data ? ` of ${formatNumberIndian(data.total)} matching` : ""}</span>
        </div>
        {rows.length === 0 && !loading ? <p className="p-4 text-sm text-muted">No products match these filters.</p> : (
          <ul className={`divide-y divide-border ${loading ? "opacity-60" : ""}`}>
            {rows.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface2">
                  <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.title}`} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{p.title}</span><span className="block text-xs text-muted">{p.type ?? "Product"}</span></span>
                  <span className="shrink-0 text-xs tabular-nums">{formatInr(p.priceInr)}</span>
                  <Badge tone={p.inStock ? "success" : "warning"}>{p.inStock ? "In stock" : "Sold out"}</Badge>
                </label>
              </li>
            ))}
          </ul>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs">
            <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="text-muted">Page {page + 1} of {Math.ceil(data.total / data.pageSize)}</span>
            <Button variant="ghost" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function PushFlow({ accountId, simulated, catalogs, sets, suggestions, canAdmin, onDone }: {
  accountId: string; simulated: boolean; catalogs: CatalogView[]; sets: { id: string; name: string; memberCount: number }[];
  suggestions: { collections: string[]; tags: string[] }; canAdmin: boolean; onDone: () => void;
}) {
  const [catalog, setCatalog] = useState(catalogs.find((c) => c.isPrimary)?.id ?? catalogs[0]?.id ?? "");
  const [mode, setMode] = useState<Mode>("CREATE");
  const [src, setSrc] = useState("ids");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [setId, setSetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<PushRunView | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!run || run.status !== "SENDING") return;
    const t = window.setInterval(async () => {
      const r = await pollPushAction(accountId, run.id).catch(() => null);
      if (r?.ok) { setRun(r.data.run); if (r.data.run.status !== "SENDING") { onDone(); toast.success(r.data.run.failed ? `Finished. ${r.data.run.failed} items need attention.` : "Finished. All items were accepted."); } }
    }, 4000);
    return () => window.clearInterval(t);
  }, [run, accountId, onDone]);

  const sourceOk = src === "ids" ? text.trim().length > 0 : src === "pick" ? picked.length > 0 : !!setId;
  async function doPreview() {
    setBusy(true); setError(null); setPreview(null); setRun(null);
    const source = src === "ids" ? { kind: "ids" as const, text } : src === "pick" ? { kind: "products" as const, ids: picked } : { kind: "set" as const, setId };
    const r = await previewPushAction(accountId, { catalogDbId: catalog, mode, source }).catch(() => null);
    setBusy(false);
    if (!r) { setError("Something went wrong. Please try again."); return; }
    if (!r.ok) { setError(r.error); return; }
    setPreview(r.data);
  }
  async function doRun() {
    if (!preview) return;
    setBusy(true);
    const r = await runPushAction(accountId, preview.runId).catch(() => null);
    setBusy(false); setOpen(false);
    if (!r) { toast.error("Something went wrong. Please try again."); return; }
    if (!r.ok) { setError(r.error); toast.error(r.error); return; }
    setRun(r.data.run); setPreview(null);
    if (r.data.run.status === "DONE") { onDone(); toast.success(r.data.run.failed ? `Pushed. ${r.data.run.failed} items need attention.` : `Pushed ${r.data.run.sent} items${r.data.run.simulated ? " (simulated)" : ""}.`); }
    else toast.info("Sent to Meta. Checking progress.");
  }
  async function retry() {
    if (!run) return;
    setBusy(true);
    const r = await retryFailedAction(accountId, run.id).catch(() => null);
    if (!r || !r.ok) { setBusy(false); const m = r && !r.ok ? r.error : "Something went wrong."; setError(m); toast.error(m); return; }
    setBusy(false);
    const rr = await runPushAction(accountId, r.data.runId).catch(() => null);
    if (rr?.ok) { setRun(rr.data.run); onDone(); toast.success(`Retried ${r.data.count} items.`); } else if (rr && !rr.ok) toast.error(rr.error);
  }

  if (catalogs.length === 0) return <Card className="p-4 text-sm text-muted">Connect a Meta catalog first. Your Shopify Facebook and Instagram channel creates one for you.</Card>;
  return (
    <Card className="space-y-5 p-4 sm:p-5">
      <div><h3 className="text-base font-semibold">Push products to Meta</h3><p className="text-sm text-muted">Send products, prices and stock from your store to your Meta catalog so your ads always show the right things.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Catalog" htmlFor="pf-cat"><Select id="pf-cat" value={catalog} onChange={(e) => setCatalog(e.target.value)}>{catalogs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="What should happen?" htmlFor="pf-mode" hint={MODE_HELP[mode]}>
          <Select id="pf-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)}><option value="CREATE">Add or refresh products</option><option value="UPDATE">Update existing products only</option>{canAdmin && <option value="DELETE">Remove products</option>}</Select>
        </Field>
      </div>
      <div className="space-y-3">
        <p className="text-sm font-medium">Which products?</p>
        <Tabs label="Choose products by" value={src} onChange={(v) => { setSrc(v); setPreview(null); }} items={[{ id: "ids", label: "Paste IDs or SKUs" }, { id: "pick", label: "Pick from list" }, { id: "set", label: "Use a product set" }]} />
        {src === "ids" && <Field label="Product IDs, SKUs or retailer IDs" htmlFor="pf-ids" hint="One per line or separated by commas. Up to 500."><textarea id="pf-ids" value={text} onChange={(e) => setText(e.target.value)} rows={4} className="w-full rounded-lg border border-border bg-card p-3 font-mono text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" placeholder="SKU-1001&#10;shopify_123_456" /></Field>}
        {src === "pick" && <ProductPicker accountId={accountId} selected={picked} onChange={(ids) => { setPicked(ids.slice(0, 1000)); setPreview(null); }} suggestions={suggestions} />}
        {src === "set" && <Field label="Product set" htmlFor="pf-set" hint="Sets are groups defined by rules, like in stock bestsellers.">
          <Select id="pf-set" value={setId} onChange={(e) => setSetId(e.target.value)}><option value="">Choose a set</option>{sets.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount} products)</option>)}</Select></Field>}
      </div>
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      <div className="flex justify-end"><Button disabled={!sourceOk || busy || !catalog} onClick={doPreview}>{busy && !preview ? "Checking..." : "Preview items"}</Button></div>

      {preview && (
        <div className="space-y-3 border-t border-border pt-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold">{formatNumberIndian(preview.total)} items ready</h4>
            {preview.warningCount > 0 && <Badge tone="warning"><AlertTriangle size={11} className="mr-1" aria-hidden /> {preview.warningCount} with warnings</Badge>}
            {preview.simulated && <SimulatedBadge />}
          </div>
          {preview.notFound.length > 0 && <p role="alert" className="text-sm text-warning">Could not find: {preview.notFound.slice(0, 8).join(", ")}{preview.notFound.length > 8 ? ` and ${preview.notFound.length - 8} more` : ""}.</p>}
          {preview.truncated && <p className="text-sm text-muted">Only the first 1,000 items are sent per push.</p>}
          <DataTableLite caption="Items that will be sent" rows={preview.items.slice(0, 50)} rowKey={(i) => i.retailerId} columns={[
            { key: "img", header: "Picture", render: (i) => i.imageUrl ? <Image src={i.imageUrl} alt="" width={36} height={36} unoptimized className="h-9 w-9 rounded object-cover" /> : <span className="text-xs text-danger">Missing</span> },
            { key: "t", header: "Title", render: (i) => <span className="block max-w-[14rem]"><span className="block truncate" title={i.title}>{i.title}</span><span className="block truncate font-mono text-[10px] text-muted">{i.retailerId}</span></span> },
            { key: "p", header: "Price", align: "right", render: (i) => formatInr(i.priceInr) },
            { key: "a", header: "Stock", render: (i) => i.availability },
            { key: "w", header: "Heads up", render: (i) => i.warnings.length ? <span className="text-xs text-warning">{i.warnings.join(" ")}</span> : <span className="text-xs text-muted">Looks good</span> },
          ]} />
          {preview.total > 50 && <p className="text-xs text-muted">Showing the first 50 of {formatNumberIndian(preview.total)}.</p>}
          <div className="flex justify-end"><Button onClick={() => setOpen(true)}>{mode === "DELETE" ? "Review removal" : "Review and push"}</Button></div>
        </div>
      )}

      {run && (
        <div className="space-y-3 border-t border-border pt-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold">{run.status === "SENDING" ? "Meta is processing your products" : run.status === "FAILED" ? "The push did not go through" : "Push finished"}</h4>
            <Badge tone={run.status === "DONE" ? (run.failed ? "warning" : "success") : run.status === "FAILED" ? "danger" : "neutral"}>{run.status === "SENDING" ? "In progress" : run.status === "DONE" ? "Done" : "Failed"}</Badge>
            {run.simulated && <SimulatedBadge />}
          </div>
          {run.status === "SENDING" ? <Progress value={Math.min(95, run.total ? (run.sent / run.total) * 100 : 30)} /> : <p className="text-sm">{formatNumberIndian(run.sent)} accepted, {formatNumberIndian(run.failed)} need attention.</p>}
          <ErrorTable errors={run.errors} />
          {run.failed > 0 && run.status !== "SENDING" && <Button variant="secondary" disabled={busy} onClick={retry}><RotateCcw size={14} aria-hidden /> Retry the failed items</Button>}
        </div>
      )}

      <PreviewConfirm open={open} onClose={() => setOpen(false)} busy={busy} simulated={simulated} safeLabel={mode === "DELETE" ? "Remove from catalog" : "Push to Meta"} onConfirm={doRun} title={mode === "DELETE" ? "Remove these products?" : "Push these products?"}
        summary={[`${formatNumberIndian(preview?.total ?? 0)} items ${mode === "CREATE" ? "added or refreshed in" : mode === "UPDATE" ? "updated in" : "removed from"} "${catalogs.find((c) => c.id === catalog)?.name}".`, "Prices are in rupees. A lower current price is sent as a sale price.", mode === "DELETE" ? "Ads that use these items will stop showing them." : "This changes your catalog only. It does not start or spend on any ad."]}
        warnings={[...(preview && preview.warningCount > 0 ? [`${preview.warningCount} items have warnings. Meta may reject items with no picture or price.`] : []), ...(mode === "DELETE" ? ["Removed items can be added again later, but ads may pause meanwhile."] : [])]} />
    </Card>
  );
}
