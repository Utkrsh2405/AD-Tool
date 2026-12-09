"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";
import { saveCoreSizesAction } from "@/server/size-availability/actions";

export interface SizeTableRow {
  id: string; title: string; spend7d: number; sizesInStock: number; sizesTotal: number; shareInStock: number | null;
  coreShare: number | null; missingCore: string[]; flagged: boolean; sizeList: string;
}

export function SizeView({ rows, core, canEdit }: { rows: SizeTableRow[]; core: string[]; canEdit: boolean }) {
  const [text, setText] = useState(core.join(", "));
  const [pending, start] = useTransition();
  function save() {
    start(async () => {
      const r = await saveCoreSizesAction(text).catch(() => ({ ok: false, error: "Could not save. Please try again.", sizes: undefined }));
      if (r.ok) { toast.success("Core sizes saved"); if (r.sizes) setText(r.sizes.join(", ")); } else toast.error(r.error ?? "Could not save.");
    });
  }
  const cols: DataColumn<SizeTableRow>[] = [
    { id: "title", header: "Product", accessor: (r) => r.title, sortable: true },
    { id: "spend7d", header: "Ad spend (7 days)", accessor: (r) => r.spend7d, format: "inr", align: "right", sortable: true },
    { id: "share", header: "Sizes in stock", accessor: (r) => r.shareInStock, format: "percent", ratio: true, align: "right", sortable: true },
    { id: "core", header: "Core sizes in stock", accessor: (r) => r.coreShare, format: "percent", ratio: true, align: "right", sortable: true },
    { id: "missing", header: "Core sizes out", accessor: (r) => r.missingCore.join(", ") },
    { id: "sizes", header: "All sizes", accessor: (r) => r.sizeList, defaultVisible: false },
    {
      id: "flag", header: "Status", accessor: (r) => (r.flagged ? "Fix now" : "OK"), sortable: true,
      render: (r) => (r.flagged ? <Badge tone="danger">Advertised, core sizes out</Badge> : <Badge tone="success">OK</Badge>),
    },
    {
      id: "action", header: "What to do", accessor: () => "",
      render: (r) => r.flagged
        ? <Link href="/product-intelligence/stoploss" className="text-accent hover:underline" aria-label={`Pause or exclude ${r.title} using stop loss`}>Pause or exclude</Link>
        : <span className="text-muted">-</span>,
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted">Core sizes (for example S, M, L, XL or 7-10)
          <Input aria-label="Core sizes" className="mt-1 block w-64" value={text} onChange={(e) => setText(e.target.value)} disabled={!canEdit} maxLength={200} />
        </label>
        {canEdit && <Button variant="secondary" onClick={save} disabled={pending}>Save core sizes</Button>}
      </div>
      <DataTable<SizeTableRow>
        id="core-size-availability" columns={cols} rows={rows} rowKey={(r) => r.id} caption="Core size availability by product" exportName="core-size-availability" searchable
        emptyTitle="No products with sizes found" emptyDescription="Sync your Shopify products. Variants named like S, M, L or 7, 8, 9 are read as sizes."
      />
    </div>
  );
}
