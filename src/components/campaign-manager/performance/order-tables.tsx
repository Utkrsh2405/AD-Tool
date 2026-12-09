"use client";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";
import type { RegionRow, TrafficRow } from "@/server/campaign-manager/performance/query";
import { TRAFFIC_LABEL } from "@/server/campaign-manager/performance/metrics";

const regionCols: DataColumn<RegionRow>[] = [
  { id: "state", header: "State", accessor: (r) => r.state, sortable: true, align: "left", format: "text" },
  { id: "orders", header: "Orders", accessor: (r) => r.orders, sortable: true, format: "number" },
  { id: "revenue", header: "Net sales", accessor: (r) => r.revenue, sortable: true, format: "inr" },
  { id: "share", header: "Share of sales", accessor: (r) => r.share, sortable: true, format: "percent", ratio: true },
  { id: "aov", header: "Avg. order value", accessor: (r) => r.aov, sortable: true, format: "inr" },
  { id: "newCustomers", header: "New customers", accessor: (r) => r.newCustomers, sortable: true, format: "number" },
  { id: "spend", header: "Ad spend", accessor: () => "Soon", sortable: false, align: "right", format: "text", className: "text-muted" },
];

export function RegionTable({ rows }: { rows: RegionRow[] }) {
  const orders = rows.reduce((s, r) => s + r.orders, 0);
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  return (
    <DataTable<RegionRow>
      id="cm-region" columns={regionCols} rows={rows} rowKey={(r) => r.key} caption="Orders and net sales by state"
      exportName="region-analysis" searchable searchPlaceholder="Search states"
      totals={{ orders, revenue, share: revenue > 0 ? 1 : null, aov: orders ? revenue / orders : null, newCustomers: rows.reduce((s, r) => s + r.newCustomers, 0), spend: null }}
      emptyTitle="No orders in this period" emptyDescription="Orders from your store show up here by delivery state."
    />
  );
}

const trafficCols: DataColumn<TrafficRow>[] = [
  { id: "label", header: "Traffic source", accessor: (r) => TRAFFIC_LABEL[r.key], sortable: true, align: "left", format: "text", className: "min-w-[12rem]" },
  { id: "orders", header: "Orders", accessor: (r) => r.orders, sortable: true, format: "number" },
  { id: "revenue", header: "Net sales", accessor: (r) => r.revenue, sortable: true, format: "inr" },
  { id: "share", header: "Share of sales", accessor: (r) => r.share, sortable: true, format: "percent", ratio: true },
  { id: "newCustomers", header: "New customers", accessor: (r) => r.newCustomers, sortable: true, format: "number" },
  { id: "aov", header: "Avg. order value", accessor: (r) => r.aov, sortable: true, format: "inr" },
  { id: "spend", header: "Ad spend", accessor: (r) => r.spend, sortable: true, format: "inr" },
  { id: "roas", header: "ROAS (store, est.)", accessor: (r) => r.roas, sortable: true, format: "multiplier" },
];

export function TrafficTable({ rows }: { rows: TrafficRow[] }) {
  const orders = rows.reduce((s, r) => s + r.orders, 0);
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  return (
    <DataTable<TrafficRow>
      id="cm-organic-paid" columns={trafficCols} rows={rows} rowKey={(r) => r.key} caption="Orders and net sales by traffic source"
      exportName="organic-vs-paid" bare
      totals={{ orders, revenue, share: revenue > 0 ? 1 : null, newCustomers: rows.reduce((s, r) => s + r.newCustomers, 0), aov: orders ? revenue / orders : null, spend: null, roas: null }}
    />
  );
}
