"use client";
import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import type { MerchantProductItem } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { DataTableLite, PreviewConfirm, SimulatedBadge } from "@/components/studio";
import { listPushRunsAction, merchantStatusAction, previewPushAction, productFacetsAction, retryFailedAction, runPushAction, searchProductsAction, setupDataSourceAction } from "@/server/google-studio/actions-merchant";
import type { MappedItem, ProductRow, PushRunView, StudioState } from "@/server/google-studio/types";
import { formatInr, formatNumberIndian, timeAgo } from "@/lib/format";

type Mode = "create" | "update" | "delete";
type Status = Awaited<ReturnType<typeof merchantStatusAction>>;
const TONE = { APPROVED: "success", PENDING: "warning", DISAPPROVED: "danger", UNKNOWN: "neutral" } as const;
const RUN_TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { DONE: "success", PARTIAL: "warning", FAILED: "danger", RUNNING: "neutral" };

export function MerchantManager({ state }: { state: StudioState }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [runs, setRuns] = useState<PushRunView[]>([]);
  const [facets, setFacets] = useState<{ vendors: string[]; types: string[] }>({ vendors: [], types: [] });
  const [tab, setTab] = useState("pick");
  const [q, setQ] = useState("");
  const [vendor, setVendor] = useState("");
  const [ptype, setPtype] = useState("");
  const [stock, setStock] = useState(false);
  const [pasted, setPasted] = useState("");
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>("update");
  const [mapped, setMapped] = useState<{ items: MappedItem[]; blocking: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [searching, startSearch] = useTransition();
  const [setupBusy, setSetupBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, r, f] = await Promise.all([merchantStatusAction(), listPushRunsAction(), productFacetsAction()]);
      setStatus(s); setRuns(r); setFacets(f);
    } catch {
      setStatus({ ok: false, error: "Could not load Merchant Center. Try again in a moment." });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (tab !== "pick") return;
    startSearch(async () => {
      try { setRows(await searchProductsAction({ q, vendor: vendor || undefined, productType: ptype || undefined, inStockOnly: stock })); }
      catch { toast.error("Could not load products. Try again."); }
    });
  }, [tab, q, vendor, ptype, stock]);

  async function findPasted() {
    const ids = pasted.split(/[\s,]+/).filter(Boolean);
    if (!ids.length) { toast.info("Paste some product IDs or SKUs first."); return; }
    let r: ProductRow[];
    try { r = await searchProductsAction({ ids }); } catch { toast.error("Could not look those up. Try again."); return; }
    setRows(r); setSel(new Set(r.map((x) => x.id)));
    toast[r.length ? "success" : "info"](r.length ? `Found ${r.length} of ${ids.length}.` : "None of those were found.");
  }
  async function preview() {
    let r: Awaited<ReturnType<typeof previewPushAction>>;
    try { r = await previewPushAction([...sel], mode); } catch { toast.error("Could not prepare the preview. Try again."); return; }
    if (!r.ok) { toast.error(r.error); return; }
    setMapped({ items: r.items, blocking: r.blocking });
  }
  async function run() {
    setBusy(true);
    let r: Awaited<ReturnType<typeof runPushAction>>;
    try { r = await runPushAction([...sel], mode); } catch { setBusy(false); toast.error("Sending may not have finished. Check Recent pushes before trying again."); return; }
    setBusy(false); setMapped(null);
    if (!r.ok) { toast.error(r.error); return; }
    toast[r.run.status === "FAILED" ? "error" : "success"](`${r.run.inserted} product(s) ${mode === "delete" ? "removed" : "sent"}${r.run.failed.length ? `, ${r.run.failed.length} had problems` : ""}.`);
    setSel(new Set()); void load();
  }
  async function retry(id: string) {
    const r = await retryFailedAction(id);
    if (r.ok) { (r.run.inserted > 0 ? toast.success : toast.error)(r.run.inserted > 0 ? `Retried: ${r.run.inserted} sent${r.run.failed.length ? `, ${r.run.failed.length} still have problems` : ""}.` : "Retried: nothing could be sent. Fix the problems listed (for example add a product image) and try again."); void load(); } else toast.error(r.error);
  }

  if (!status) return <div aria-busy="true" aria-label="Loading Merchant Center" className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>;
  if (!status.ok) return <p role="alert" className="text-sm text-danger">{status.error}</p>;

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Merchant Center {status.simulated && <SimulatedBadge />}</h2>
            {status.connected ? <p className="text-sm text-muted">Account {status.merchantId} · {status.approved} approved, {status.pending} waiting, {status.disapproved} rejected.</p> : <p className="text-sm text-muted">No Merchant Center account is linked to this Google Ads account yet.</p>}
            {status.note && <p role="alert" className="mt-1 text-xs text-warning">{status.note}</p>}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" aria-label="Refresh status" onClick={() => void load()}><RefreshCw size={14} aria-hidden /></Button>
            {status.connected && <Button variant="secondary" disabled={setupBusy || !state.canWrite} onClick={async () => { setSetupBusy(true); const r = await setupDataSourceAction(); setSetupBusy(false); if (r.ok) toast.success(r.message); else toast.error(r.error); }}>{setupBusy ? "Setting up..." : "Set up product data source"}</Button>}
          </div>
        </div>
        {!status.connected && (
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Create a free Merchant Center account at merchants.google.com with your store website.</li>
            <li>In Merchant Center open Settings, then Linked accounts, and link your Google Ads account.</li>
            <li>Come back, <Link href="/settings/connections?connect=google" className="text-accent underline">reconnect Google</Link>, and your Merchant account shows up here.</li>
          </ol>
        )}
        {status.connected && <p className="mt-3 text-xs text-muted">One-time step: Google needs a product data source of type API before AdPilot can send products. If sending fails with a registration message, open Merchant Center, Settings, API access, register once, then try again.</p>}
      </Card>

      {status.connected && (
        <>
          <section aria-label="Push products" className="space-y-4">
            <h2 className="text-sm font-semibold">Push products</h2>
            <Tabs label="How to choose products" value={tab} onChange={setTab} items={[{ id: "pick", label: "Pick from my products" }, { id: "paste", label: "Paste IDs or SKUs" }]} />
            {tab === "paste" ? (
              <div><label htmlFor="m-paste" className="block text-sm font-medium">Product IDs or SKUs (spaces, commas or new lines)</label><textarea id="m-paste" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" /><Button variant="secondary" className="mt-2" onClick={findPasted}>Find products</Button></div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-4">
                <Input aria-label="Search products" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
                <Select aria-label="Filter by brand" value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">All brands</option>{facets.vendors.map((v) => <option key={v}>{v}</option>)}</Select>
                <Select aria-label="Filter by product type" value={ptype} onChange={(e) => setPtype(e.target.value)}><option value="">All types</option>{facets.types.map((v) => <option key={v}>{v}</option>)}</Select>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={stock} onChange={(e) => setStock(e.target.checked)} />In stock only</label>
              </div>
            )}
            {searching ? <Skeleton className="h-40" /> : rows.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">No products match. Sync your store or change the filters.</p> : (
              <div className="max-h-96 overflow-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm"><caption className="sr-only">Products to send</caption>
                  <thead className="sticky top-0 bg-surface2 text-xs text-muted"><tr><th className="w-8 p-2"><input type="checkbox" aria-label="Select all products" checked={sel.size === rows.length && rows.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} className="h-4 w-4 accent-[hsl(var(--accent))]" /></th><th className="p-2">Product</th><th className="hidden p-2 sm:table-cell">Brand</th><th className="p-2 text-right">Price</th><th className="p-2">Notes</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.id} className="border-t border-border"><td className="p-2"><input type="checkbox" aria-label={`Select ${r.title}`} checked={sel.has(r.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(r.id); else n.delete(r.id); setSel(n); }} className="h-4 w-4 accent-[hsl(var(--accent))]" /></td>
                      <td className="max-w-[220px] truncate p-2 font-medium">{r.title}</td><td className="hidden p-2 text-muted sm:table-cell">{r.vendor ?? "-"}</td><td className="p-2 text-right tabular-nums">{formatInr(r.price)}</td>
                      <td className="p-2 space-x-1">{!r.hasImage && <Badge tone="danger">No image</Badge>}{!r.inStock && <Badge tone="warning">Out of stock</Badge>}</td></tr>))}</tbody></table>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="What to do" value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="w-64"><option value="create">Add new products</option><option value="update">Add or update products</option><option value="delete">Remove from Google</option></Select>
              <Button disabled={sel.size === 0 || !state.canWrite} onClick={preview}>Preview {sel.size || ""} product(s)</Button>
              {!state.canWrite && <span className="text-xs text-warning">You need Marketer access.</span>}
            </div>
          </section>

          <section aria-label="Recent pushes">
            <h2 className="mb-2 text-sm font-semibold">Recent pushes</h2>
            {runs.length === 0 ? <p className="text-sm text-muted">Nothing sent yet.</p> : (
              <ul className="space-y-2">{runs.map((r) => (
                <li key={r.id} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm">{formatNumberIndian(r.total)} product(s), {r.mode} · {timeAgo(r.createdAt)} {r.simulated && <SimulatedBadge />}</p><div className="flex items-center gap-2"><Badge tone={RUN_TONE[r.status] ?? "neutral"}>{r.status.toLowerCase()}</Badge>{r.failed.length > 0 && state.canWrite && <Button variant="secondary" onClick={() => retry(r.id)}>Retry failed</Button>}</div></div>
                  {r.failed.length > 0 && <div className="mt-2"><DataTableLite caption="Products with problems" rowKey={(f) => f.offerId + f.message} rows={r.failed} columns={[{ key: "o", header: "Product", render: (f) => f.offerId }, { key: "m", header: "Problem", render: (f) => f.message }]} /></div>}
                </li>))}</ul>
            )}
          </section>

          {status.items.length > 0 && (
            <section aria-label="Product status"><h2 className="mb-2 text-sm font-semibold">Product status in Google</h2>
              <DataTableLite<MerchantProductItem> caption="Product approval status" rowKey={(i) => i.offerId} rows={status.items} columns={[
                { key: "n", header: "Product", render: (i) => i.title ?? i.name },
                { key: "s", header: "Status", render: (i) => <Badge tone={TONE[i.status]}>{i.status === "APPROVED" ? "Approved" : i.status === "PENDING" ? "Waiting" : i.status === "DISAPPROVED" ? "Rejected" : "Unknown"}</Badge> },
                { key: "i", header: "Issues", render: (i) => (i.issues.length ? i.issues.map((x) => x.description).join(" ") : "None") },
              ]} />
            </section>
          )}
        </>
      )}

      <PreviewConfirm open={!!mapped} onClose={() => setMapped(null)} onConfirm={run} busy={busy} simulated={state.demo} safeLabel={mode === "delete" ? "Remove from Google" : "Send to Google"} title="Check before sending"
        summary={[`${mode === "delete" ? "Removes" : "Sends"} ${new Set(mapped?.items.map((i) => i.productId)).size} product(s) (${mapped?.items.length ?? 0} items, one per size or variant) ${mode === "delete" ? "from" : "to"} Merchant Center.`, "Sending products cannot spend money by itself. Ads only run if a campaign uses them."]}
        warnings={mapped && mapped.blocking > 0 ? [`${mapped.blocking} product(s) have no image or price and will be skipped.`] : undefined}>
        {mapped && (
          <div className="max-h-56 overflow-auto"><DataTableLite caption="Products to send" rowKey={(i) => i.offerId} rows={mapped.items} columns={[
            { key: "t", header: "Product", render: (i) => <span className="block max-w-[160px] truncate">{i.title}</span> },
            { key: "p", header: "Price", align: "right", render: (i) => formatInr(i.priceInr) },
            { key: "a", header: "Stock", render: (i) => (i.availability === "in_stock" ? "In stock" : "Out") },
            { key: "x", header: "Notes", render: (i) => (i.issues.length ? i.issues[0] : "OK") },
          ]} /></div>
        )}
      </PreviewConfirm>
    </div>
  );
}
