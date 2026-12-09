"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { fieldClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildCsv, csvNumber, downloadCsv } from "./csv";
import { formatCell } from "./format-cell";
import { nextSort, stableSort, useColumnVisibility } from "./use-table-state";
import type { DataColumn, Density, ServerMode, SortState } from "./types";

export interface DataTableProps<T> {
  /** Unique per screen; keys the persisted column choices. */
  id: string;
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (r: T) => string;
  caption: string;
  /** Optional totals row, keyed by column id (raw values). */
  totals?: Record<string, string | number | null | undefined>;
  serverMode?: ServerMode;
  searchable?: boolean;
  searchPlaceholder?: string;
  filterChips?: ReactNode;
  toolbarExtra?: ReactNode;
  selectable?: boolean;
  selectedKeys?: Set<string>;
  onSelectionChange?: (keys: Set<string>) => void;
  /** Called for "Export all" (server mode, where the table holds only one page). */
  onExportAll?: () => void;
  exportName?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  /** Accessible name for a row's selection checkbox. */
  rowLabel?: (row: T) => string;
  emptyDescription?: string;
  className?: string;
  /** Hide the toolbar (search, columns, export). */
  bare?: boolean;
}

function isRight<T>(c: DataColumn<T>) {
  return c.align === "right" || (c.align !== "left" && !!c.format && c.format !== "text" && c.format !== "badge");
}

function renderCell<T>(c: DataColumn<T>, row: T): ReactNode {
  if (c.render) return c.render(row);
  const v = c.accessor(row);
  if (c.format === "badge" && v !== null && v !== undefined && v !== "") {
    return <Badge tone={c.badgeTone?.(v, row) ?? "neutral"}>{String(v)}</Badge>;
  }
  return formatCell(v, c.format, { ratio: c.ratio, compact: c.compact });
}

export function DataTable<T>(p: DataTableProps<T>) {
  const { id, columns, rows, serverMode } = p;
  const [vis, setVis] = useColumnVisibility(id, columns);
  const [density, setDensity] = useState<Density>("comfortable");
  const [localSort, setLocalSort] = useState<SortState>(null);
  const [search, setSearch] = useState(serverMode?.search ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const urlSearch = serverMode?.search;
  useEffect(() => { if (urlSearch !== undefined) setSearch(urlSearch); }, [urlSearch]);
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPickerOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickerOpen]);
  const sort = serverMode ? serverMode.sort : localSort;

  const visibleCols = useMemo(() => columns.filter((c) => vis[c.id] !== false), [columns, vis]);

  const shown = useMemo(() => {
    if (serverMode) return rows;
    let r = rows;
    const q = search.trim().toLowerCase();
    if (q) r = r.filter((row) => columns.some((c) => String(c.accessor(row) ?? "").toLowerCase().includes(q)));
    const sc = sort ? columns.find((c) => c.id === sort.id) : undefined;
    return sc && sort ? stableSort(r, sc.accessor, sort.desc) : r;
  }, [rows, columns, search, sort, serverMode]);

  const defs = useMemo<ColumnDef<T>[]>(
    () => visibleCols.map((c) => ({ id: c.id, header: c.header, accessorFn: (r: T) => c.accessor(r) })),
    [visibleCols],
  );
  const table = useReactTable({ data: shown, columns: defs, getCoreRowModel: getCoreRowModel(), getRowId: (r) => p.rowKey(r), manualSorting: true });

  function changeSort(colId: string) {
    const n = nextSort(sort, colId);
    if (serverMode) serverMode.onChange({ page: 0, pageSize: serverMode.pageSize, sort: n });
    else setLocalSort(n);
  }

  function exportCsv() {
    const totals = p.totals;
    const csv = buildCsv(
      visibleCols.map((c) => ({ header: c.header, value: (r: T) => csvNumber(c.accessor(r), c.format) })),
      shown,
      totals ? visibleCols.map((c, i) => (i === 0 ? "Total" : csvNumber(totals[c.id], c.format) ?? "")) : undefined,
    );
    downloadCsv(p.exportName ?? id, csv);
  }

  const sel = p.selectedKeys ?? new Set<string>();
  const allSelected = shown.length > 0 && shown.every((r) => sel.has(p.rowKey(r)));
  function toggleAll() {
    const n = new Set(sel);
    for (const r of shown) { if (allSelected) n.delete(p.rowKey(r)); else n.add(p.rowKey(r)); }
    p.onSelectionChange?.(n);
  }
  function toggleOne(k: string) {
    const n = new Set(sel);
    if (n.has(k)) n.delete(k); else n.add(k);
    p.onSelectionChange?.(n);
  }

  const pad = density === "compact" ? "px-3 py-1.5" : "px-3 py-2.5";
  const groups = useMemo(() => {
    const m = new Map<string, DataColumn<T>[]>();
    for (const c of columns) { const g = c.group ?? "Columns"; m.set(g, [...(m.get(g) ?? []), c]); }
    return [...m.entries()];
  }, [columns]);
  const colSpan = visibleCols.length + (p.selectable ? 1 : 0);
  const pageCount = serverMode ? Math.max(1, Math.ceil(serverMode.total / serverMode.pageSize)) : 1;
  const go = (page: number) => serverMode?.onChange({ page, pageSize: serverMode.pageSize, sort: serverMode.sort });

  return (
    <div className={cn("space-y-3", p.className)}>
      {!p.bare && <div className="flex flex-wrap items-center gap-2">
        {p.searchable !== false && (
          <div className="relative min-w-[10rem] flex-1 sm:max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="search" aria-label="Search table" value={search} placeholder={p.searchPlaceholder ?? "Search"}
              onChange={(e) => {
                setSearch(e.target.value);
                serverMode?.onChange({ page: 0, pageSize: serverMode.pageSize, sort: serverMode.sort, search: e.target.value });
              }}
              className={cn(fieldClass, "pl-8")}
            />
          </div>
        )}
        {p.filterChips}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {p.toolbarExtra}
          <Button variant="secondary" aria-label="Toggle compact rows" aria-pressed={density === "compact"} onClick={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}>
            {density === "compact" ? "Roomy" : "Compact"}
          </Button>
          <div className="relative">
            <Button variant="secondary" aria-haspopup="dialog" aria-expanded={pickerOpen} onClick={() => setPickerOpen((o) => !o)}>
              <Columns3 aria-hidden className="h-4 w-4" /> Columns
            </Button>
            {pickerOpen && (
              <div
                role="dialog" aria-label="Choose columns"
                className="absolute right-0 z-30 mt-1 max-h-72 w-60 overflow-auto rounded-xl border border-border bg-card p-3 shadow-lg"
                onKeyDown={(e) => { if (e.key === "Escape") setPickerOpen(false); }}
              >
                {groups.map(([g, cs]) => (
                  <fieldset key={g} className="mb-2">
                    <legend className="mb-1 text-xs font-medium text-muted">{g}</legend>
                    {cs.map((c) => (
                      <label key={c.id} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                        <input type="checkbox" checked={vis[c.id] !== false} onChange={(e) => setVis({ ...vis, [c.id]: e.target.checked })} />
                        {c.header}
                      </label>
                    ))}
                  </fieldset>
                ))}
                <Button variant="ghost" className="w-full" onClick={() => setPickerOpen(false)}>Done</Button>
              </div>
            )}
          </div>
          <Button variant="secondary" onClick={exportCsv} disabled={!shown.length} aria-label="Export visible rows as CSV">
            <Download aria-hidden className="h-4 w-4" /> Export CSV
          </Button>
          {p.onExportAll && <Button variant="ghost" onClick={p.onExportAll}>Export all</Button>}
        </div>
      </div>}

      {p.error ? (
        <EmptyState
          title="We could not load this table" description={p.error}
          actions={p.onRetry ? <Button variant="secondary" onClick={p.onRetry}>Try again</Button> : undefined}
        />
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-border bg-card" aria-busy={p.loading || undefined}>
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">{p.caption}</caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-card text-xs text-muted">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {p.selectable && (
                    <th scope="col" className="w-9 px-3 py-2">
                      <input type="checkbox" aria-label="Select all rows" checked={allSelected} onChange={toggleAll} />
                    </th>
                  )}
                  {hg.headers.map((h, i) => {
                    const c = visibleCols[i];
                    const active = sort?.id === c.id;
                    return (
                      <th
                        key={h.id} scope="col"
                        aria-sort={active ? (sort?.desc ? "descending" : "ascending") : undefined}
                        className={cn("whitespace-nowrap px-3 py-2 font-medium", isRight(c) ? "text-right" : "text-left")}
                      >
                        {c.sortable === false ? (
                          flexRender(h.column.columnDef.header, h.getContext())
                        ) : (
                          <button
                            type="button" onClick={() => changeSort(c.id)} aria-label={`Sort by ${c.header}`}
                            className="inline-flex items-center gap-1 rounded hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {c.header}
                            {active && (sort?.desc ? <ArrowDown aria-hidden className="h-3 w-3" /> : <ArrowUp aria-hidden className="h-3 w-3" />)}
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border">
              {p.loading
                ? Array.from({ length: 6 }, (_, i) => (
                    <tr key={i}>{Array.from({ length: colSpan }, (_, j) => <td key={j} className={pad}><Skeleton className="h-4 w-full" /></td>)}</tr>
                  ))
                : table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="hover:bg-surface2/50" aria-selected={p.selectable ? sel.has(row.id) : undefined}>
                      {p.selectable && (
                        <td className={pad}><input type="checkbox" aria-label={p.rowLabel ? `Select ${p.rowLabel(row.original)}` : "Select row"} checked={sel.has(row.id)} onChange={() => toggleOne(row.id)} /></td>
                      )}
                      {visibleCols.map((c) => (
                        <td key={c.id} className={cn(pad, "align-middle", isRight(c) && "text-right tabular-nums", c.className)}>{renderCell(c, row.original)}</td>
                      ))}
                    </tr>
                  ))}
              {!p.loading && !shown.length && (
                <tr>
                  <td colSpan={colSpan} className="p-0">
                    <EmptyState
                      title={p.emptyTitle ?? "Nothing to show yet"}
                      description={p.emptyDescription ?? "Try a different date range or clear your filters."}
                      className="border-0"
                    />
                  </td>
                </tr>
              )}
            </tbody>
            {p.totals && !p.loading && shown.length > 0 && (
              <tfoot className="sticky bottom-0 border-t border-border bg-surface2 font-medium">
                <tr>
                  {p.selectable && <td className={pad} />}
                  {visibleCols.map((c, i) => (
                    <td key={c.id} className={cn(pad, isRight(c) && "text-right tabular-nums")}>
                      {i === 0 ? "Total" : p.totals?.[c.id] === undefined ? "—" : formatCell(p.totals[c.id], c.format, { ratio: c.ratio, compact: c.compact })}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {serverMode && !p.error && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{serverMode.total.toLocaleString("en-IN")} rows</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" aria-label="Previous page" disabled={serverMode.page <= 0} onClick={() => go(serverMode.page - 1)}>
              <ChevronLeft aria-hidden className="h-4 w-4" />
            </Button>
            <span>Page {serverMode.page + 1} of {pageCount}</span>
            <Button variant="ghost" aria-label="Next page" disabled={serverMode.page + 1 >= pageCount} onClick={() => go(serverMode.page + 1)}>
              <ChevronRight aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
