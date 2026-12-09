"use client";
import { useMemo, useState, useTransition } from "react";
import { toast } from "@/components/ui/toast";
import { Select } from "@/components/ui/select";
import { Search } from "lucide-react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import type { Platform, SpendCategory } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/format";
import { resetCampaignBucketAction, setCampaignBucketAction } from "@/server/settings/categories";
import { CAT_LABEL } from "./cat-labels";

export interface CampaignRow {
  id: string;
  platform: Platform;
  name: string;
  spend30: number;
  category: SpendCategory;
  manual: boolean;
}
const CATS: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION"];

export function CampaignTable({ rows, canEdit }: { rows: CampaignRow[]; canEdit: boolean }) {
  const [data, setData] = useState(rows);
  const [sorting, setSorting] = useState<SortingState>([{ id: "spend30", desc: true }]);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const [sel, setSel] = useState<string[]>([]);
  const [bulk, setBulk] = useState<SpendCategory | "">("");

  const setBucket = (id: string, c: SpendCategory) =>
    start(async () => {
      const r = await setCampaignBucketAction(id, c);
      if (r.ok) { toast.success(r.message || "Bucket updated."); setData((d) => d.map((x) => (x.id === id ? { ...x, category: c, manual: true } : x))); } else toast.error(r.message);
    });
  const reset = (id: string) =>
    start(async () => {
      const r = await resetCampaignBucketAction(id);
      if (r.ok) { toast.success(r.message || "Back to automatic."); setData((d) => d.map((x) => (x.id === id ? { ...x, manual: false } : x))); } else toast.error(r.message);
    });

  const applyBulk = () =>
    start(async () => {
      if (!bulk) return;
      const results = await Promise.all(sel.map((id) => setCampaignBucketAction(id, bulk)));
      const okIds = sel.filter((_, i) => results[i]!.ok);
      setData((d) => d.map((x) => (okIds.includes(x.id) ? { ...x, category: bulk, manual: true } : x)));
      setSel([]);
      setBulk("");
      if (okIds.length === sel.length) toast.success(`Moved ${okIds.length} campaign${okIds.length === 1 ? "" : "s"} to ${CAT_LABEL[bulk]}.`);
      else toast.error(`Only ${okIds.length} of ${sel.length} could be moved.`);
    });

  const columns = useMemo<ColumnDef<CampaignRow>[]>(() => {
    const cols: ColumnDef<CampaignRow>[] = [
      { accessorKey: "platform", header: "Platform", cell: (c) => (c.getValue() === "META" ? "Meta" : "Google") },
      { accessorKey: "name", header: "Campaign", cell: (c) => <span className="break-words">{String(c.getValue())}</span> },
      { accessorKey: "spend30", header: "30-day spend", cell: (c) => formatInr(Number(c.getValue()), { compact: true }) },
      {
        accessorKey: "category",
        header: "Bucket",
        cell: (c) => {
          const r = c.row.original;
          return (
            <div className="flex items-center gap-2">
              <Badge tone={r.category === "PERFORMANCE" ? "success" : "neutral"}>{CAT_LABEL[r.category]}</Badge>
              {r.manual && <span className="text-xs text-muted">manual</span>}
            </div>
          );
        },
      },
    ];
    if (canEdit) {
      cols.unshift({
        id: "pick",
        header: "",
        enableSorting: false,
        cell: (c) => (
          <input type="checkbox" aria-label={`Select ${c.row.original.name}`} checked={sel.includes(c.row.original.id)}
            onChange={(e) => setSel((s) => (e.target.checked ? [...s, c.row.original.id] : s.filter((x) => x !== c.row.original.id)))} />
        ),
      });
      cols.push({
        id: "actions",
        header: "Change",
        enableSorting: false,
        cell: (c) => {
          const r = c.row.original;
          return (
            <div className="flex items-center gap-2">
              <Select
                aria-label={`Bucket for ${r.name}`}
                className="!w-auto"
                disabled={pending}
                value={r.category === "UNCATEGORIZED" ? "" : r.category}
                onChange={(e) => setBucket(r.id, e.target.value as SpendCategory)}
              >
                {r.category === "UNCATEGORIZED" && (
                  <option value="" disabled>
                    Choose…
                  </option>
                )}
                {CATS.map((k) => (
                  <option key={k} value={k}>
                    {CAT_LABEL[k]}
                  </option>
                ))}
              </Select>
              {r.manual && (
                <Button variant="ghost" disabled={pending} onClick={() => reset(r.id)}>
                  Reset to auto
                </Button>
              )}
            </div>
          );
        },
      });
    }
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, pending, sel]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter: q },
    onSortingChange: setSorting,
    onGlobalFilterChange: setQ,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-sm text-sm">
          <span className="sr-only">Search campaigns</span>
          <Search size={14} className="pointer-events-none absolute left-3 top-3 text-muted" />
          <Input className="pl-9" placeholder="Search campaigns…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {canEdit && sel.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-sm animate-fade-in">
            <span>{sel.length} selected</span>
            <Select aria-label="Move selected to bucket" className="!w-auto" value={bulk} onChange={(e) => setBulk(e.target.value as SpendCategory)}>
              <option value="" disabled>Move to…</option>
              {CATS.map((k) => <option key={k} value={k}>{CAT_LABEL[k]}</option>)}
            </Select>
            <Button disabled={!bulk || pending} onClick={applyBulk}>Apply</Button>
            <Button variant="ghost" onClick={() => setSel([])}>Clear</Button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-muted">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const s = h.column.getIsSorted();
                  return (
                    <th key={h.id} className="whitespace-nowrap px-3 py-2 font-medium" aria-sort={s === "asc" ? "ascending" : s === "desc" ? "descending" : undefined}>
                      {h.column.getCanSort() ? (
                        <button className="inline-flex items-center gap-1" onClick={h.column.getToggleSortingHandler()}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          <span aria-hidden>{s === "asc" ? "↑" : s === "desc" ? "↓" : ""}</span>
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id} className="border-b border-border transition-colors last:border-0 hover:bg-surface2">
                {r.getVisibleCells().map((c) => (
                  <td key={c.id} className="px-3 py-2 align-middle">
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))}
            {table.getRowModel().rows.length === 0 && (
              <tr>
                <td className="px-3 py-6 text-center text-muted" colSpan={columns.length}>
                  No campaigns found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted">
        <span>
          Page {table.getState().pagination.pageIndex + 1} of {Math.max(1, table.getPageCount())}
        </span>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            Previous
          </Button>
          <Button variant="secondary" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
