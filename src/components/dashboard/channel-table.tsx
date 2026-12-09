"use client";
import { useState } from "react";
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import type { Channel, MetricValues } from "@/lib/metrics/types";
import { formatMetric, pick } from "./fmt";

interface Row {
  name: string;
  spend: number | null;
  roas: number | null;
  cpa: number | null;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  purchases: number | null;
}

const toRow = (name: string, v: MetricValues): Row => ({
  name,
  spend: pick(v, "ad_spend", "spend"),
  roas: pick(v, "platform_roas", "roas"),
  cpa: pick(v, "cpa", "cac"),
  ctr: pick(v, "ctr"),
  cpc: pick(v, "cpc"),
  cpm: pick(v, "cpm"),
  purchases: pick(v, "purchases", "platform_purchases"),
});

export function ChannelTable({ byChannel, total, channels, indian }: { byChannel: Record<Channel, MetricValues>; total: MetricValues; channels: Channel[]; indian: boolean }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const data: Row[] = [
    ...(channels.includes("META") ? [toRow("Meta", byChannel.META)] : []),
    ...(channels.includes("GOOGLE") ? [toRow("Google", byChannel.GOOGLE)] : []),
  ];
  const sum = toRow("Total", total);
  const cols: ColumnDef<Row>[] = [
    { accessorKey: "name", header: "Channel", cell: (c) => <span className="font-medium">{c.getValue<string>()}</span> },
    { accessorKey: "spend", header: "Spend", cell: (c) => formatMetric(c.getValue<number | null>(), "inr", indian) },
    { accessorKey: "roas", header: "Platform ROAS", cell: (c) => formatMetric(c.getValue<number | null>(), "multiplier") },
    { accessorKey: "cpa", header: "Cost per order", cell: (c) => formatMetric(c.getValue<number | null>(), "inr", indian) },
    { accessorKey: "ctr", header: "CTR", cell: (c) => formatMetric(c.getValue<number | null>(), "percent") },
    { accessorKey: "cpc", header: "CPC", cell: (c) => formatMetric(c.getValue<number | null>(), "inr", false) },
    { accessorKey: "cpm", header: "CPM", cell: (c) => formatMetric(c.getValue<number | null>(), "inr", false) },
    { accessorKey: "purchases", header: "Purchases", cell: (c) => formatMetric(c.getValue<number | null>(), "number") },
  ];
  const table = useReactTable({ data, columns: cols, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm" aria-label="Ad channels">
      <h2 className="mb-3 text-sm font-medium">Ad channels</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm tabular-nums">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-border text-xs text-muted">
                {hg.headers.map((h, i) => {
                  const dir = h.column.getIsSorted();
                  return (
                    <th key={h.id} scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className={i === 0 ? "py-2 text-left font-medium" : "py-2 text-right font-medium"}>
                      <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 hover:text-fg">
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <span aria-hidden="true">{dir === "asc" ? "↑" : dir === "desc" ? "↓" : ""}</span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id} className="border-b border-border/60 transition-colors hover:bg-surface2/60">
                {r.getVisibleCells().map((c, i) => (
                  <td key={c.id} className={i === 0 ? "py-2" : "py-2 text-right"}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                ))}
              </tr>
            ))}
            <tr className="font-medium">
              <td className="py-2">Total</td>
              <td className="py-2 text-right">{formatMetric(sum.spend, "inr", indian)}</td>
              <td className="py-2 text-right">{formatMetric(sum.roas, "multiplier")}</td>
              <td className="py-2 text-right">{formatMetric(sum.cpa, "inr", indian)}</td>
              <td className="py-2 text-right">{formatMetric(sum.ctr, "percent")}</td>
              <td className="py-2 text-right">{formatMetric(sum.cpc, "inr", false)}</td>
              <td className="py-2 text-right">{formatMetric(sum.cpm, "inr", false)}</td>
              <td className="py-2 text-right">{formatMetric(sum.purchases, "number")}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
