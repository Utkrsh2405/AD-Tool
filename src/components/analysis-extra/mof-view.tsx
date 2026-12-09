"use client";
import { ReportView } from "@/components/data/report-view";
import type { DataColumn } from "@/components/data/types";
import type { MofRow } from "@/server/mof-reports/query";

const cols: DataColumn<MofRow>[] = [
  { id: "name", header: "Campaign", accessor: (r) => r.name, sortable: true },
  { id: "platform", header: "Platform", accessor: (r) => r.platform, format: "badge" },
  { id: "spend", header: "Spend", accessor: (r) => r.spend, format: "inr", align: "right", sortable: true },
  { id: "clicks", header: "Link clicks", accessor: (r) => r.linkClicks, format: "number", align: "right", sortable: true },
  { id: "cart", header: "Added to cart", accessor: (r) => r.addToCart, format: "number", align: "right", sortable: true },
  { id: "cartRate", header: "Click to cart", accessor: (r) => r.cartRate, format: "percent", ratio: true, align: "right", sortable: true },
  { id: "checkout", header: "Started checkout", accessor: (r) => r.checkout, format: "number", align: "right", sortable: true },
  { id: "checkoutRate", header: "Cart to checkout", accessor: (r) => r.checkoutRate, format: "percent", ratio: true, align: "right", sortable: true },
  { id: "purchases", header: "Purchases", accessor: (r) => r.purchases, format: "number", align: "right", sortable: true },
  { id: "purchaseRate", header: "Checkout to purchase", accessor: (r) => r.purchaseRate, format: "percent", ratio: true, align: "right", sortable: true },
  { id: "costPerCart", header: "Cost per cart", accessor: (r) => r.costPerCart, format: "inr", align: "right", sortable: true, defaultVisible: false },
];

export function MofView({ rows }: { rows: MofRow[] }) {
  return (
    <div className="space-y-2">
    <p className="text-xs text-muted">A dash means that step is not tracked for the campaign, or its count is higher than the step before it (for example view-through), so no rate is shown.</p>
    <ReportView<MofRow> reportKey="mof-funnel" title="Funnel by campaign" columns={cols} rows={rows} rowKey={(r) => r.id}
      caption="Middle of funnel by campaign" exportName="mof-funnel" searchable
      emptyTitle="No funnel data for this period" emptyDescription="Add to cart and checkout counts appear once your pixel or conversion tracking reports them." />
    </div>
  );
}
