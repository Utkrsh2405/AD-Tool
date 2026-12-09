"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Inbox, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { DataTable } from "@/components/data/data-table";
import { deferWithUndo } from "@/components/rules/defer";
import { formatInr, timeAgo } from "@/lib/format";
import {
  addExemption, approveExclusion, dismissExclusion, excludeProductManually, exportStoplossLog, includeProduct, removeExemption,
} from "@/server/product-stoploss/actions";
import { statusText } from "@/server/product-stoploss/pure";
import type { ExcludedView, ExemptionView, HistoryView, PendingView } from "@/server/product-stoploss/queries";
import { ProductPicker, type PickedProduct } from "./product-picker";

function useAct() {
  const router = useRouter();
  return async function act<T extends { ok: boolean }>(p: Promise<T>, okMsg: (r: T) => string, errMsg = "Something went wrong. Please try again.") {
    const r = await p.catch(() => null);
    if (!r) { toast.error(errMsg); return null; }
    if (!r.ok) { toast.error((r as unknown as { error: string }).error); router.refresh(); return null; }
    toast.success(okMsg(r));
    router.refresh();
    return r;
  };
}

export function ApprovalsPanel({ pending, canEdit }: { pending: PendingView[]; canEdit: boolean }) {
  const act = useAct();
  const [hidden, setHidden] = useState<string[]>([]);
  const visible = pending.filter((p) => !hidden.includes(p.id));
  const hide = (id: string) => setHidden((h) => [...h, id]);
  const unhide = (id: string) => setHidden((h) => h.filter((x) => x !== id));

  const go = (p: PendingView, kind: "approve" | "dismiss") => {
    hide(p.id);
    deferWithUndo(
      kind === "approve" ? `Removing "${p.productName}" from your ads in 5 seconds…` : `Dismissing "${p.productName}"…`,
      async () => {
        const r = await act(kind === "approve" ? approveExclusion(p.id) : dismissExclusion(p.id), (x) => ("message" in x ? String((x as { message: string }).message) : "Dismissed. Nothing was changed."));
        if (!r) unhide(p.id);
      },
      () => unhide(p.id),
    );
  };

  if (visible.length === 0) return <EmptyState icon={Inbox} title="Nothing waiting for you" description="When a rule finds a product to remove, it will show up here. Nothing is removed from your ads until you approve it." />;
  return (
    <ul className="space-y-2" aria-label="Products waiting for approval">
      {visible.map((p) => (
        <li key={p.id}>
          <Card className="space-y-2 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">{p.productName}</p>
                <p className="text-xs text-muted">Rule: {p.ruleName} · found {timeAgo(p.createdAt)}</p>
              </div>
              {p.savedEstimate !== null && <Badge tone="warning">Est. saving {formatInr(p.savedEstimate)} / 7 days</Badge>}
            </div>
            {p.reasons.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">{p.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
            {p.exempt && <p className="text-xs text-warning">This product is on your never-remove list, so approving will skip it.</p>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!canEdit} onClick={() => go(p, "approve")} aria-label={`Approve removing ${p.productName}`}>Approve and remove</Button>
              <Button variant="secondary" disabled={!canEdit} onClick={() => go(p, "dismiss")} aria-label={`Dismiss ${p.productName}`}>Dismiss</Button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function ExcludedPanel({ rows, canEdit, onAdd }: { rows: ExcludedView[]; canEdit: boolean; onAdd: () => void }) {
  const act = useAct();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Products currently left out of your ads. Put one back any time.</p>
        <Button variant="secondary" disabled={!canEdit} onClick={onAdd}>Remove a product manually</Button>
      </div>
      <DataTable<ExcludedView>
        id="stoploss-excluded" caption="Products removed from your ads" rows={rows} rowKey={(r) => r.productId} exportName="stoploss-removed-products"
        emptyTitle="No products removed" emptyDescription="Products removed by your rules or by you will be listed here."
        columns={[
          { id: "title", header: "Product", accessor: (r) => r.title, format: "text", sortable: true },
          { id: "stock", header: "Stock left", accessor: (r) => r.stock, format: "number", sortable: true },
          { id: "since", header: "Removed", accessor: (r) => timeAgo(r.addedAt), format: "text" },
          {
            id: "act", header: "Action", accessor: () => "", format: "text",
            render: (r) => (
              <Button variant="secondary" disabled={!canEdit || busy === r.productId} aria-label={`Put ${r.title} back in ads`}
                onClick={async () => { setBusy(r.productId); await act(includeProduct(r.productId), () => `${r.title} is back in your ads.`); setBusy(null); }}>
                <Undo2 size={14} aria-hidden /> Put back
              </Button>
            ),
          },
        ]}
      />
    </div>
  );
}

export function AddProductDialog({ open, mode, initial, onClose }: { open: boolean; mode: "exempt" | "exclude"; initial: PickedProduct | null; onClose: () => void }) {
  const act = useAct();
  const [p, setP] = useState<PickedProduct | null>(initial);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setP(initial); setNote(""); } }

  async function submit() {
    if (!p) return;
    setBusy(true);
    const r = mode === "exempt"
      ? await act(addExemption(p.id, note), (x) => `${p.title} will never be removed.${(x as { wasExcluded?: boolean }).wasExcluded ? " It is still removed right now: put it back from the Removed tab." : ""}`)
      : await act(excludeProductManually(p.id), (x) => (x as unknown as { message: string }).message);
    setBusy(false);
    if (r) onClose();
  }
  return (
    <Dialog open={open} onClose={onClose} title={mode === "exempt" ? "Never remove a product" : "Remove a product from ads"}
      description={mode === "exempt" ? "Stoploss rules will always skip this product." : "The product is left out of your ads right away. You can put it back later."}>
      <div className="space-y-3">
        <ProductPicker value={p} onPick={setP} />
        {mode === "exempt" && (
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-fg">Note (optional)</span>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="For example: Festive bestseller" />
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={!p || busy}>{busy ? "Working…" : mode === "exempt" ? "Add to never-remove list" : "Remove from ads"}</Button>
        </div>
      </div>
    </Dialog>
  );
}

export function ExemptionsPanel({ rows, canEdit, onAdd }: { rows: ExemptionView[]; canEdit: boolean; onAdd: () => void }) {
  const act = useAct();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Products your rules must never remove, such as bestsellers.</p>
        <Button disabled={!canEdit} onClick={onAdd}>Add a product</Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No protected products" description="Add products here to make sure stoploss never takes them out of your ads." />
      ) : (
        <ul className="space-y-2" aria-label="Never-remove list">
          {rows.map((e) => (
            <li key={e.productId}>
              <Card className="flex items-center gap-3 p-3">
                <ShieldCheck size={16} aria-hidden className="shrink-0 text-success" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{e.title}</p>
                  {e.note && <p className="truncate text-xs text-muted">{e.note}</p>}
                </div>
                <Button variant="ghost" disabled={!canEdit} aria-label={`Remove ${e.title} from the never-remove list`} onClick={() => void act(removeExemption(e.productId), () => `${e.title} can now be removed by rules.`)}>
                  <Trash2 size={14} aria-hidden /> Remove
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HistoryPanel({ rows }: { rows: HistoryView[] }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    const r = await exportStoplossLog().catch(() => null);
    setBusy(false);
    if (!r || !r.ok) return toast.error("Could not prepare the file. Please try again.");
    const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = r.filename; a.click();
    URL.revokeObjectURL(url);
    toast.success("Run log downloaded.");
  }
  const tone = (s: string) => (s === "APPLIED" ? "success" : s === "PENDING_APPROVAL" ? "warning" : s === "FAILED" ? "danger" : "neutral");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Every check and action, newest first. Savings are estimates.</p>
        <Button variant="secondary" onClick={download} disabled={busy}><Download size={14} aria-hidden /> {busy ? "Preparing…" : "Download CSV"}</Button>
      </div>
      <DataTable<HistoryView>
        id="stoploss-history" caption="Stoploss run history" rows={rows} rowKey={(r) => r.id} exportName="stoploss-history" searchPlaceholder="Search products or rules"
        emptyTitle="No runs yet" emptyDescription="When a rule runs, what it found and did appears here."
        columns={[
          { id: "when", header: "When", accessor: (r) => r.createdAt, format: "text", sortable: true, render: (r) => timeAgo(r.createdAt) },
          { id: "rule", header: "Rule", accessor: (r) => r.ruleName, format: "text", sortable: true },
          { id: "product", header: "Product", accessor: (r) => r.productName, format: "text", sortable: true },
          { id: "status", header: "What happened", accessor: (r) => statusText(r.status), format: "badge", badgeTone: (_v, r) => tone(r.status) },
          { id: "saved", header: "Est. saving (7 days)", accessor: (r) => r.savedEstimate, format: "inr", sortable: true },
          { id: "msg", header: "Details", accessor: (r) => r.message ?? "", format: "text", defaultVisible: false },
        ]}
      />
    </div>
  );
}

