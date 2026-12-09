"use client";
import type { ReactNode } from "react";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";

export interface LiteColumn<T> { key: string; header: string; render: (row: T) => ReactNode; className?: string; align?: "right" }

/** Thin wrapper over DataTable (same props as before). Render an EmptyState yourself when there are no rows. */
export function DataTableLite<T>({ columns, rows, rowKey, caption, className }: {
  columns: LiteColumn<T>[]; rows: T[]; rowKey: (r: T) => string; caption: string; className?: string;
}) {
  const cols: DataColumn<T>[] = columns.map((c) => ({
    id: c.key, header: c.header, accessor: () => null, sortable: false, align: c.align ?? "left", className: c.className, render: c.render,
  }));
  return <DataTable id={`lite:${caption}`} caption={caption} columns={cols} rows={rows} rowKey={rowKey} className={className} searchable={false} bare />;
}
