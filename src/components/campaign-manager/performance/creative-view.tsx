"use client";
import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";
import type { BucketRow, CreativeRow } from "@/server/campaign-manager/performance/query";
import type { MetricRow } from "@/server/campaign-manager/performance/metrics";
import { Note } from "./notes";

type V = "overview" | "funnel" | "comparison" | "roas" | "omni";
const TABS: { id: V; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "funnel", label: "Funnel" }, { id: "comparison", label: "Comparison" },
  { id: "roas", label: "ROAS" }, { id: "omni", label: "Omni" },
];

const share = (a: number, b: number) => (b > 0 ? a / b : null);

function cols<R extends MetricRow>(view: V, total: MetricRow, extra?: (r: R) => React.ReactNode, nameHeader = "Creative type"): DataColumn<R>[] {
  const c = (id: string, header: string, accessor: DataColumn<R>["accessor"], more: Partial<DataColumn<R>> = {}): DataColumn<R> => ({ id, header, accessor, sortable: true, ...more });
  const out: DataColumn<R>[] = [c("name", nameHeader, (r) => r.name, { align: "left", format: "text" })];
  if (view === "overview") {
    out.push(
      c("spend", "Spend", (r) => r.spend, { format: "inr" }), c("impressions", "Impressions", (r) => r.impressions, { format: "number", compact: true }),
      c("clicks", "Clicks", (r) => r.clicks, { format: "number" }), c("ctr", "CTR", (r) => r.ctr, { format: "percent", ratio: true }), c("cpc", "CPC", (r) => r.cpc, { format: "inr" }),
    );
  } else if (view === "funnel") {
    out.push(
      c("spend", "Spend", (r) => r.spend, { format: "inr" }), c("clicks", "Clicks", (r) => r.clicks, { format: "number" }),
      c("addToCart", "Add to cart", (r) => r.addToCart, { format: "number" }), c("cartRate", "Cart rate", (r) => r.cartRate, { format: "percent", ratio: true }),
      c("initiateCheckout", "Checkouts", (r) => r.initiateCheckout, { format: "number" }), c("checkoutRate", "Checkout rate", (r) => r.checkoutRate, { format: "percent", ratio: true }),
      c("purchases", "Orders", (r) => r.purchases, { format: "number" }), c("purchaseRate", "Purchase rate", (r) => r.purchaseRate, { format: "percent", ratio: true }),
    );
  } else if (view === "comparison") {
    out.push(
      c("spend", "Spend", (r) => r.spend, { format: "inr" }),
      c("spendShare", "Share of spend", (r) => share(r.spend, total.spend), { format: "percent", ratio: true }),
      c("revShare", "Share of revenue", (r) => share(r.purchaseValue, total.purchaseValue), { format: "percent", ratio: true }),
      c("orderShare", "Share of orders", (r) => share(r.purchases, total.purchases), { format: "percent", ratio: true }),
      c("roasIdx", "ROAS vs average", (r) => (r.roas != null && total.roas ? r.roas / total.roas : null), { format: "multiplier" }),
    );
  } else {
    out.push(
      c("spend", "Spend", (r) => r.spend, { format: "inr" }), c("purchaseValue", "Revenue", (r) => r.purchaseValue, { format: "inr" }),
      c("roas", "ROAS", (r) => r.roas, { format: "multiplier" }), c("cpa", "Cost per order", (r) => r.cpa, { format: "inr" }),
    );
  }
  if (extra) out.push({ id: "action", header: "Details", accessor: () => "", sortable: false, align: "left", render: (r) => extra(r) });
  return out;
}

export function CreativeView({ buckets, creatives, total, platformName }: { buckets: BucketRow[]; creatives: CreativeRow[]; total: MetricRow; platformName: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const rawView = sp.get("view");
  const view = (TABS.some((t) => t.id === rawView) ? rawView : "overview") as V;
  const type = sp.get("type");
  const drill = buckets.find((b) => b.name === type) ?? null;

  function set(over: Record<string, string | null>) {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(over)) { if (v === null) next.delete(k); else next.set(k, v); }
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  }

  const bucketCols = useMemo(() => cols<BucketRow>(view, total, (r) => (
    <Button variant="secondary" aria-label={`View creatives for ${r.name}`} disabled={r.creativeCount === 0} onClick={() => set({ type: r.name })}>
      <Eye aria-hidden className="h-4 w-4" /> View creatives <span className="text-muted">({r.creativeCount})</span>
    </Button>
  )), // eslint-disable-next-line react-hooks/exhaustive-deps
  [view, total, sp.toString()]);
  const creativeCols = useMemo(() => cols<CreativeRow>(view, total, undefined, "Creative"), [view, total]);
  const list = drill ? creatives.filter((c) => c.bucket === drill.name) : [];

  return (
    <div className="space-y-4">
      <Tabs label="Creative views" items={TABS.map((t) => ({ id: t.id, label: t.label }))} value={view} onChange={(id) => set({ view: id === "overview" ? null : id })} />
      {view === "omni" && (
        <Note tone="warning">
          <Badge tone="soon" className="mr-1.5">Sample / Soon</Badge>
          Omni shows online sales only. Offline and in-store sales are not connected yet, so these are the same online numbers as the ROAS view.
        </Note>
      )}
      <DataTable<BucketRow>
        id={`cm-creative-types-${view}`} columns={bucketCols} rows={buckets} rowKey={(r) => r.key}
        caption={`${platformName} creative types`} exportName={`creative-types-${view}`} bare
        totals={Object.fromEntries(bucketCols.map((c) => [c.id, c.id === "name" || c.id === "action" ? null : (c.accessor(total as BucketRow) as number | null)]))}
        emptyTitle="No creative data in this period"
      />
      {drill && (
        <section aria-label={`${drill.name} creatives`} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{drill.name} creatives</h2>
            <Button variant="ghost" onClick={() => set({ type: null })}>Close</Button>
          </div>
          <DataTable<CreativeRow>
            id={`cm-creatives-${view}`} columns={creativeCols} rows={list} rowKey={(r) => r.key}
            caption={`${drill.name} creatives`} exportName={`creatives-${drill.name}`} searchable searchPlaceholder="Search creatives"
            emptyTitle="No creatives of this type had spend in this period"
          />
        </section>
      )}
    </div>
  );
}
