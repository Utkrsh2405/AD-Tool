"use client";
import { useMemo, useState } from "react";
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from "@tanstack/react-table";
import { formatInr } from "@/lib/format";

export interface MemberRow { id: string; title: string; price: number; stockPct: number; why: string[] }

export function MembersTable({ rows }: { rows: MemberRow[] }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const columns = useMemo<ColumnDef<MemberRow>[]>(() => [
    { accessorKey: "title", header: "Product" },
    { accessorKey: "price", header: "Price", cell: (c) => formatInr(c.getValue<number>()) },
    { accessorKey: "stockPct", header: "In stock", cell: (c) => `${Math.round(c.getValue<number>())}%` },
    { accessorKey: "why", header: "Why it matched", enableSorting: false, cell: (c) => <span className="text-muted">{c.getValue<string[]>().join(" · ")}</span> },
  ], []);
  const table = useReactTable({ data: rows, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() });

  if (rows.length === 0) return <p className="text-sm text-muted">No products match right now.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-surface2 text-xs uppercase text-muted">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const dir = h.column.getIsSorted();
                return (
                  <th key={h.id} className="px-3 py-2 font-medium" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}>
                    {h.column.getCanSort() ? (
                      <button type="button" onClick={h.column.getToggleSortingHandler()} className="uppercase">
                        {flexRender(h.column.columnDef.header, h.getContext())}{dir === "asc" ? " ↑" : dir === "desc" ? " ↓" : ""}
                      </button>
                    ) : flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((r) => (
            <tr key={r.id} className="border-t border-border">
              {r.getVisibleCells().map((c) => <td key={c.id} className="px-3 py-2 align-top">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
