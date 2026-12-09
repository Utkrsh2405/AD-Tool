"use client";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Info, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { toast } from "@/components/ui/toast";
import { fieldClass } from "@/components/ui/input";
import { ReportView } from "@/components/data/report-view";
import { buildCsv, csvNumber, downloadCsv } from "@/components/data/csv";
import { formatCell } from "@/components/data/format-cell";
import { loadVisibility } from "@/components/data/use-table-state";
import type { DataColumn } from "@/components/data/types";
import type { InsightRow, PlatformTotals } from "@/server/analytics/product-insights";
import { QUADRANT_LABEL } from "@/lib/product/quadrants";
import { ANALYZE_BY, CANNED_VIEWS, filtersOf, type AnalyticsParams } from "@/server/product-intel/params";
import { deleteAnalyticsReport, exportAnalyticsRows, saveAnalyticsReport } from "@/server/product-intel/actions";
import { cn } from "@/lib/utils";
import { AnalyticsChart } from "./analytics-chart";

export interface SavedReportView { id: string; name: string; query: Record<string, string> }

interface Props {
  rows: InsightRow[];
  totals: { meta: PlatformTotals; google: PlatformTotals; total: PlatformTotals };
  rowCount: number;
  page: number;
  pageSize: number;
  params: AnalyticsParams;
  from: string;
  to: string;
  mayDoubleCount: boolean;
  hasEstimated: boolean;
  saved: SavedReportView[];
  canSave: boolean;
  canDelete: boolean;
}

const ESTIMATE_HINT = "Estimated: Meta does not report this at product level, so spend is shared out across products by their share of ad activity.";

function Est({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return <>{children}</>;
  return (
    <Tooltip label={ESTIMATE_HINT}>
      <span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-2" aria-label={`Estimated value ${typeof children === "string" ? children : ""}`}>~{children}</span>
    </Tooltip>
  );
}

function cols(by: string): DataColumn<InsightRow>[] {
  const money = (id: string, header: string, group: string, get: (r: InsightRow) => number | null, est: (r: InsightRow) => boolean, fmt: "inr" | "multiplier" | "number", sortable: boolean, visible = true): DataColumn<InsightRow> => ({
    id, header, group, format: fmt, sortable, defaultVisible: visible, accessor: get,
    render: (r) => <Est show={est(r)}>{formatCell(get(r), fmt)}</Est>,
  });
  return [
    {
      id: "name", header: by === "product" ? "Product" : (ANALYZE_BY.find((a) => a.id === by)?.label ?? "Name"), group: "Basics", sortable: true, align: "left", accessor: (r) => r.name,
      render: (r) => <span className="block max-w-[16rem] truncate font-medium" title={r.name}>{r.name}</span>,
    },
    { id: "productCount", header: "Products", group: "Basics", format: "number", accessor: (r) => r.productCount, defaultVisible: by !== "product" && by !== "sku" },
    money("spend", "Spend", "Spend", (r) => r.total.spend, (r) => r.isEstimated, "inr", true),
    money("revenue", "Revenue", "Revenue", (r) => r.total.revenue, () => false, "inr", true),
    money("roas", "ROAS", "ROAS", (r) => r.total.roas, (r) => r.isEstimated, "multiplier", true),
    money("orders", "Orders", "Orders", (r) => r.total.orders, () => false, "number", true),
    money("metaSpend", "Meta spend", "Spend", (r) => r.meta.spend, (r) => r.meta.isEstimated, "inr", true, false),
    money("googleSpend", "Google spend", "Spend", (r) => r.google.spend, (r) => r.google.isEstimated, "inr", true, false),
    money("metaRevenue", "Meta revenue", "Revenue", (r) => r.meta.revenue, () => false, "inr", false, false),
    money("googleRevenue", "Google revenue", "Revenue", (r) => r.google.revenue, () => false, "inr", false, false),
    money("metaRoas", "Meta ROAS", "ROAS", (r) => r.meta.roas, (r) => r.meta.isEstimated, "multiplier", false, false),
    money("googleRoas", "Google ROAS", "ROAS", (r) => r.google.roas, (r) => r.google.isEstimated, "multiplier", false, false),
    money("metaOrders", "Meta orders", "Orders", (r) => r.meta.orders, () => false, "number", false, false),
    money("googleOrders", "Google orders", "Orders", (r) => r.google.orders, () => false, "number", false, false),
    { id: "impressions", header: "Impressions", group: "Reach", format: "number", sortable: true, defaultVisible: false, compact: true, accessor: (r) => r.total.impressions },
    { id: "clicks", header: "Clicks", group: "Reach", format: "number", sortable: true, defaultVisible: false, accessor: (r) => r.total.clicks },
    { id: "ctr", header: "CTR", group: "Reach", format: "percent", ratio: true, sortable: true, defaultVisible: false, accessor: (r) => r.total.ctr },
  ];
}

function totalsRow(t: Props["totals"]): Record<string, number | null> {
  return {
    productCount: null, spend: t.total.spend, revenue: t.total.revenue, roas: t.total.roas, orders: t.total.orders,
    metaSpend: t.meta.spend, googleSpend: t.google.spend, metaRevenue: t.meta.revenue, googleRevenue: t.google.revenue,
    metaRoas: t.meta.roas, googleRoas: t.google.roas, metaOrders: t.meta.orders, googleOrders: t.google.orders,
    impressions: t.total.impressions, clicks: t.total.clicks, ctr: t.total.ctr,
  };
}

export function AnalyticsView(p: Props) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [, startNav] = useTransition();
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [exporting, setExporting] = useState(false);
  const [filters, setFilters] = useState({ minSpend: p.params.minSpend?.toString() ?? "", maxSpend: p.params.maxSpend?.toString() ?? "", minRoas: p.params.minRoas?.toString() ?? "", maxRoas: p.params.maxRoas?.toString() ?? "" });
  useEffect(() => {
    setFilters({ minSpend: p.params.minSpend?.toString() ?? "", maxSpend: p.params.maxSpend?.toString() ?? "", minRoas: p.params.minRoas?.toString() ?? "", maxRoas: p.params.maxRoas?.toString() ?? "" });
  }, [p.params.minSpend, p.params.maxSpend, p.params.minRoas, p.params.maxRoas]);
  const columns = useMemo(() => cols(p.params.by), [p.params.by]);

  function go(patch: Record<string, string | null>, resetPage = true) {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") q.delete(k); else q.set(k, v); }
    if (resetPage) q.delete("page");
    startNav(() => router.replace(`${path}?${q.toString()}`, { scroll: false }));
  }

  const hasFilter = Object.keys(filtersOf(p.params)).length > 0;
  const total = p.rowCount;

  async function exportAll() {
    setExporting(true);
    try {
      const q: Record<string, string> = {};
      sp.forEach((v, k) => { q[k] = v; });
      const r = await exportAnalyticsRows({ query: q, from: p.from, to: p.to });
      if (!r.ok) { toast.error(r.error); return; }
      // Same columns the table shows right now (the picker choice is stored per browser), plus the totals row.
      const vis = loadVisibility(window.localStorage, "product-analytics", columns);
      const visible = columns.filter((c) => vis[c.id] !== false);
      const tot = totalsRow(r.totals);
      const csv = buildCsv(
        visible.map((c) => ({ header: c.header, value: (row: InsightRow) => csvNumber(c.accessor(row), c.format) })),
        r.rows,
        visible.map((c, i) => (i === 0 ? "Total" : csvNumber(tot[c.id], c.format) ?? "")),
      );
      downloadCsv(`product-analytics-${p.params.by}-${p.from}-to-${p.to}`, csv);
      toast.success(r.truncated ? "Downloaded the first 20,000 rows." : `Downloaded ${r.rows.length} rows.`);
    } catch {
      toast.error("We could not prepare the download. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const analyzeBy = (
    <label className="flex items-center gap-1.5 text-sm">
      <span className="text-muted">Analyze by</span>
      <Select aria-label="Analyze by" value={p.params.by} onChange={(e) => go({ by: e.target.value })} className="w-auto">
        {ANALYZE_BY.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </Select>
    </label>
  );

  const small = cn(fieldClass, "w-24");
  const filterBar = (
    <details className="group rounded-lg border border-border bg-card" open={hasFilter}>
      <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium">
        Filters{hasFilter ? ` (${Object.keys(filtersOf(p.params)).length} on)` : ""}
      </summary>
      <form
        className="flex flex-wrap items-end gap-3 border-t border-border p-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          go({ minSpend: filters.minSpend, maxSpend: filters.maxSpend, minRoas: filters.minRoas, maxRoas: filters.maxRoas });
        }}
      >
        <label className="space-y-1"><span className="block text-muted">Platform</span>
          <Select aria-label="Platform" value={p.params.platform ?? ""} onChange={(e) => go({ platform: e.target.value })} className="w-auto">
            <option value="">Meta and Google</option><option value="META">Meta only</option><option value="GOOGLE">Google only</option>
          </Select></label>
        <label className="space-y-1"><span className="block text-muted">Product status</span>
          <Select aria-label="Product status" value={p.params.status ?? ""} onChange={(e) => go({ status: e.target.value })} className="w-auto">
            <option value="">Any</option><option value="ACTIVE">Active</option><option value="DRAFT">Draft</option><option value="ARCHIVED">Archived</option>
          </Select></label>
        <label className="space-y-1"><span className="block text-muted">Stock</span>
          <Select aria-label="Stock" value={p.params.stock ?? ""} onChange={(e) => go({ stock: e.target.value })} className="w-auto">
            <option value="">All</option><option value="in">In stock</option><option value="out">Out of stock</option>
          </Select></label>
        <fieldset className="space-y-1"><legend className="text-muted">Spend (INR)</legend>
          <div className="flex items-center gap-1.5">
            <input aria-label="Minimum spend" inputMode="decimal" placeholder="Min" className={small} value={filters.minSpend} onChange={(e) => setFilters({ ...filters, minSpend: e.target.value })} />
            <span aria-hidden className="text-muted">to</span>
            <input aria-label="Maximum spend" inputMode="decimal" placeholder="Max" className={small} value={filters.maxSpend} onChange={(e) => setFilters({ ...filters, maxSpend: e.target.value })} />
          </div></fieldset>
        <fieldset className="space-y-1"><legend className="text-muted">ROAS (x)</legend>
          <div className="flex items-center gap-1.5">
            <input aria-label="Minimum ROAS" inputMode="decimal" placeholder="Min" className={small} value={filters.minRoas} onChange={(e) => setFilters({ ...filters, minRoas: e.target.value })} />
            <span aria-hidden className="text-muted">to</span>
            <input aria-label="Maximum ROAS" inputMode="decimal" placeholder="Max" className={small} value={filters.maxRoas} onChange={(e) => setFilters({ ...filters, maxRoas: e.target.value })} />
          </div></fieldset>
        <Button type="submit" variant="secondary">Apply</Button>
        {hasFilter && (
          <Button type="button" variant="ghost" onClick={() => {
            setFilters({ minSpend: "", maxSpend: "", minRoas: "", maxRoas: "" });
            go({ platform: null, status: null, stock: null, quadrant: null, minSpend: null, maxSpend: null, minRoas: null, maxRoas: null, q: null });
          }}>Clear all</Button>
        )}
      </form>
    </details>
  );

  const savedPicker = p.saved.length > 0 && (
    <div className="flex items-center gap-1.5">
      <Select
        aria-label="Open a saved report" value="" className="w-auto"
        onChange={(e) => {
          const s = p.saved.find((x) => x.id === e.target.value);
          if (!s) return;
          const q = new URLSearchParams(s.query);
          startNav(() => router.replace(`${path}?${q.toString()}`, { scroll: false }));
        }}
      >
        <option value="">Saved reports ({p.saved.length})</option>
        {p.saved.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      {p.canSave && (
        <Button variant="ghost" aria-label="Delete a saved report" title="Delete a saved report" onClick={async () => {
          const name = window.prompt(`Delete which saved report? Type its name exactly:\n${p.saved.map((s) => s.name).join("\n")}`);
          const s = p.saved.find((x) => x.name === name);
          if (!s) { if (name) toast.error("No saved report has that name."); return; }
          const r = await deleteAnalyticsReport(s.id).catch(() => ({ ok: false as const, error: "Could not delete this report." }));
          if (r.ok) { toast.success("Report deleted"); router.refresh(); } else toast.error(r.error);
        }}><Trash2 aria-hidden className="h-4 w-4" /></Button>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      <ReportView<InsightRow>
        reportKey="product-analytics"
        title="Product analytics"
        views={CANNED_VIEWS}
        viewId={p.params.view}
        onViewChange={(id) => go({ view: id, by: null, sort: null, dir: null })}
        analyzeBySlot={analyzeBy}
        analyzeBy={p.params.by}
        onSaveReport={p.canSave ? (input) => saveAnalyticsReport({ ...input, filters: { ...filtersOf(p.params), sort: p.params.sort, dir: p.params.dir, by: p.params.by } }).then((r) => (r.ok ? { ok: true } : { ok: false, error: r.error })) : undefined}
        scheduleSlot={
          <Tooltip label="Scheduled emails for product reports are coming soon. Save the report for now.">
            <Button variant="secondary" disabled aria-label="Schedule (coming soon)"><CalendarClock size={15} aria-hidden /> Schedule</Button>
          </Tooltip>
        }
        chartSlot={<AnalyticsChart rows={p.rows} />}
        columns={columns}
        rows={p.rows}
        rowKey={(r) => r.key}
        caption={`Product analytics by ${p.params.by}`}
        totals={totalsRow(p.totals)}
        exportName={`product-analytics-${p.params.by}`}
        onExportAll={exporting ? undefined : () => void exportAll()}
        searchPlaceholder="Search by name"
        filterChips={
          <>
            {savedPicker}
            {p.params.quadrant && (
              <button type="button" onClick={() => go({ quadrant: null })} className="rounded-full border border-border bg-surface2 px-2.5 py-1 text-xs" aria-label={`Clear quadrant filter ${QUADRANT_LABEL[p.params.quadrant]}`}>
                Quadrant: {QUADRANT_LABEL[p.params.quadrant]} ×
              </button>
            )}
            {p.params.search && (
              <button type="button" onClick={() => go({ q: null })} className="rounded-full border border-border bg-surface2 px-2.5 py-1 text-xs" aria-label={`Clear search for ${p.params.search}`}>
                Searching: {p.params.search} ×
              </button>
            )}
          </>
        }
        emptyTitle="Nothing matches these filters"
        emptyDescription="Try a wider date range or clear some filters."
        serverMode={{
          page: p.page - 1, pageSize: p.pageSize, total, search: p.params.search,
          sort: { id: p.params.sort, desc: p.params.dir === "desc" },
          onChange: (n) => {
            if (n.search !== undefined) {
              if (debounce.current) clearTimeout(debounce.current);
              const s = n.search;
              debounce.current = setTimeout(() => go({ q: s }), 350);
              return;
            }
            go({ page: String(n.page + 1), size: String(n.pageSize), sort: n.sort?.id ?? null, dir: n.sort ? (n.sort.desc ? "desc" : "asc") : null }, false);
          },
        }}
      />
      {filterBar}
      {p.mayDoubleCount && (
        <p role="note" className="flex items-start gap-1.5 text-xs text-warning"><Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          One product can sit in several {p.params.by === "set" ? "sets" : "collections"}, so rows can add up to more than your real total. The Total row counts each product once.</p>
      )}
      {p.hasEstimated && (
        <p role="note" className="flex items-start gap-1.5 text-xs text-muted"><Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Numbers marked with ~ are estimated: Meta spend is shared across products when Meta does not report it per product.</p>
      )}
    </div>
  );
}
