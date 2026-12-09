"use client";
import { useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Pencil, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { DataTable } from "@/components/data/data-table";
import { downloadCsv } from "@/components/data/csv";
import type { DataColumn } from "@/components/data/types";
import { STATUS_TABS, type CatalogStatus } from "@/lib/catalog-manager/products/status";
import { formatInr } from "@/lib/format";
import type { ProductListResult, ProductQuery, ProductRow } from "@/server/catalog-manager/products/types";
import { exportProductsCsv } from "@/server/catalog-manager/products/actions";
import { EditDialog } from "./edit-dialog";
import { BulkDialog } from "./bulk-dialog";

const STATUS_LABEL: Record<CatalogStatus, string> = { ACTIVE: "Active", EXCLUDED: "Excluded", PARTIAL: "Partially excluded", DISAPPROVED: "Disapproved" };
const STATUS_TONE: Record<CatalogStatus, "success" | "neutral" | "warning" | "danger"> = { ACTIVE: "success", EXCLUDED: "neutral", PARTIAL: "warning", DISAPPROVED: "danger" };
const PLATFORM_LABEL = { META: "Meta", GOOGLE: "Google" } as const;

function OverrideChip({ show, title }: { show: boolean; title: string }) {
  if (!show) return null;
  return <Badge tone="beta" className="ml-1.5 align-middle" title={title}>Edited</Badge>;
}

function PlatformBadges({ row }: { row: ProductRow }) {
  if (!row.platforms.length) return <span className="text-muted">Not sent yet</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {row.platforms.map((p) => {
        const bad = /reject|disapprov|error/i.test(p.status);
        const label = `${PLATFORM_LABEL[p.platform]}: ${p.status.toLowerCase()}`;
        const reasons = p.reasons.join(" ");
        return (
          <span key={p.platform} className="group/tt relative inline-flex">
            <span tabIndex={bad ? 0 : undefined} aria-label={bad && reasons ? `${label}. ${reasons}` : label}>
              <Badge tone={bad ? "danger" : /approv|active/i.test(p.status) ? "success" : "neutral"}>{label}</Badge>
            </span>
            {bad && reasons && (
              <span role="tooltip" className="pointer-events-none absolute bottom-full left-0 z-50 mb-1.5 w-max max-w-[18rem] rounded-md bg-fg px-2 py-1 text-xs font-normal text-bg opacity-0 shadow-md transition-opacity group-focus-within/tt:opacity-100 group-hover/tt:opacity-100">
                {p.reasons.map((r, i) => <span key={i} className="block">{r}</span>)}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

export function ProductsView({ data, query, canEdit }: { data: ProductListResult; query: ProductQuery; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  function go(patch: Record<string, string | null>, resetPage = true) {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") next.delete(k); else next.set(k, v); }
    if (resetPage) next.delete("page");
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const columns = useMemo<DataColumn<ProductRow>[]>(() => [
    {
      id: "image", header: "Image", accessor: () => "", sortable: false, align: "left",
      render: (r) => r.imageUrl
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={r.imageUrl} alt="" loading="lazy" className="h-10 w-10 rounded-md border border-border object-cover" />
        : <span className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface2 text-xs text-muted" aria-label="No image">-</span>,
    },
    {
      id: "name", header: "Product", accessor: (r) => r.name, sortable: true, align: "left",
      render: (r) => (
        <span className="block max-w-[16rem]">
          <span className="block truncate font-medium" title={r.name}>{r.name}<OverrideChip show={"TITLE" in r.overrides} title={`Store title: ${r.storeTitle}`} /></span>
          {r.variants && <span className="block truncate text-xs text-muted" title={r.variants}>{r.variants}</span>}
        </span>
      ),
    },
    { id: "status", header: "Status", accessor: (r) => STATUS_LABEL[r.status], sortable: true, align: "left", render: (r) => <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
    { id: "added", header: "Updated", accessor: (r) => r.addedAt.slice(0, 10), sortable: true, align: "left", render: (r) => new Date(r.addedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) },
    {
      id: "availability", header: "Availability", accessor: (r) => r.availability, sortable: true, align: "left",
      render: (r) => <span className="whitespace-nowrap capitalize">{r.availability}<OverrideChip show={"AVAILABILITY" in r.overrides} title={`Store value: ${r.storeAvailability}`} /></span>,
    },
    {
      id: "price", header: "Price", accessor: (r) => r.price, sortable: true, align: "right",
      render: (r) => <span className="whitespace-nowrap">{formatInr(r.price)}<OverrideChip show={"PRICE_OVERRIDE" in r.overrides} title={`Store price: ${formatInr(r.storePrice)}`} /></span>,
    },
    { id: "gender", header: "Gender", accessor: (r) => r.gender ?? "", align: "left", render: (r) => <span className="capitalize">{r.gender ?? <span className="text-muted">Not set</span>}<OverrideChip show={"GENDER" in r.overrides} title="Edited here" /></span> },
    { id: "platforms", header: "On Meta and Google", accessor: (r) => r.platforms.map((p) => `${p.platform}:${p.status}`).join(" "), align: "left", render: (r) => <PlatformBadges row={r} /> },
    ...(canEdit ? [{
      id: "edit", header: "Edit", accessor: () => "", sortable: false, align: "left" as const,
      render: (r: ProductRow) => (
        <button type="button" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`} className="rounded-md p-1.5 text-muted hover:bg-surface2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <Pencil aria-hidden className="h-4 w-4" />
        </button>
      ),
    } satisfies DataColumn<ProductRow>] : []),
  ], [canEdit]);

  async function exportAll() {
    const params: Record<string, string> = {};
    sp.forEach((v, k) => { params[k] = v; });
    const r = await exportProductsCsv(params);
    if (r.ok) downloadCsv("catalog-products.csv", r.csv); else toast.error(r.error);
  }

  const tabs = STATUS_TABS.map((t) => ({ id: t.id, label: <>{t.label} <span className="ml-1 text-xs text-muted" aria-label={`${data.counts[t.id]} products`}>{data.counts[t.id].toLocaleString("en-IN")}</span></> }));

  return (
    <div className="space-y-3">
      <Tabs items={tabs} value={query.tab} onChange={(id) => go({ tab: id === "ALL" ? null : id })} label="Product status" />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-xs text-muted">Availability</span>
          <Select value={query.availability} onChange={(e) => go({ avail: e.target.value === "all" ? null : e.target.value })} className="w-40" aria-label="Filter by availability">
            <option value="all">All</option><option value="in">In stock</option><option value="out">Out of stock</option>
          </Select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs text-muted">Sent to</span>
          <Select value={query.platform} onChange={(e) => go({ platform: e.target.value === "all" ? null : e.target.value })} className="w-40" aria-label="Filter by ad platform">
            <option value="all">Any platform</option><option value="META">Meta</option><option value="GOOGLE">Google</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" checked={query.overridden} onChange={(e) => go({ edited: e.target.checked ? "1" : null })} className="h-4 w-4 accent-[hsl(var(--accent))]" />
          Edited products only
        </label>
        {canEdit && (
          <Button variant="secondary" className="ml-auto" disabled={selected.size === 0} onClick={() => setBulkOpen(true)}>
            <Wand2 aria-hidden className="h-4 w-4" /> Edit {selected.size || ""} selected
          </Button>
        )}
      </div>
      {!data.hasCatalogs && (
        <p className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-muted">
          No Meta or Google catalog is connected yet, so every product shows as Active. Connect one in Settings to see approval status.
        </p>
      )}
      <DataTable<ProductRow>
        id="catalog-manager-products"
        caption="Products in your catalog"
        columns={columns}
        rows={data.rows}
        rowKey={(r) => r.id}
        selectable={canEdit}
        rowLabel={(r) => r.name}
        selectedKeys={selected}
        onSelectionChange={setSelected}
        onExportAll={exportAll}
        exportName="catalog-products"
        emptyTitle={query.tab === "ALL" && !query.q ? "No products yet" : "No products match"}
        emptyDescription={query.tab === "ALL" && !query.q ? "Connect your Shopify store and your products will appear here." : "Try another tab or clear a filter."}
        serverMode={{
          page: query.page - 1, pageSize: query.size, total: data.total, search: query.q,
          sort: { id: query.sort, desc: query.dir === "desc" },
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
      {editing && <EditDialog row={editing} onClose={() => setEditing(null)} onSaved={() => router.refresh()} />}
      <BulkDialog open={bulkOpen} ids={[...selected]} onClose={() => setBulkOpen(false)} onDone={() => { setSelected(new Set()); router.refresh(); }} />
    </div>
  );
}
