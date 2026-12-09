"use client";
import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ReportView } from "@/components/data/report-view";
import type { MetricRow } from "@/server/campaign-manager/performance/metrics";
import { metricColumns, METRIC_VIEWS, totalsFor, type ViewId } from "./metric-columns";

export interface MetricTableProps {
  reportKey: string;
  title?: string;
  caption: string;
  rows: MetricRow[];
  total: MetricRow;
  nameHeader: string;
  parentLabel?: string;
  attribution?: boolean;
  showStatus?: boolean;
  showTag?: string;
  /** Hide Funnel/ROAS/Orders tabs. */
  noViews?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

/** Shared table for reports and every performance page: Default / Funnel / ROAS / Orders views, search, sort, column picker, CSV. */
export function MetricTable(p: MetricTableProps) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const raw = sp.get("view");
  const view = (METRIC_VIEWS.some((v) => v.id === raw) ? raw : "default") as ViewId;
  const attribution = !!p.attribution;
  const views = p.noViews ? [] : METRIC_VIEWS.filter((v) => attribution || v.id !== "orders");
  const columns = useMemo(
    () => metricColumns({ nameHeader: p.nameHeader, parentLabel: p.parentLabel, attribution, view, showStatus: p.showStatus, showTag: p.showTag }),
    [p.nameHeader, p.parentLabel, attribution, view, p.showStatus, p.showTag],
  );
  const totals = useMemo(() => totalsFor(columns, p.total), [columns, p.total]);

  function setView(id: string) {
    const next = new URLSearchParams(sp.toString());
    if (id === "default") next.delete("view"); else next.set("view", id);
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  }

  return (
    <ReportView<MetricRow>
      reportKey={`${p.reportKey}-${view}`}
      title={p.title}
      views={views}
      viewId={view}
      onViewChange={setView}
      columns={columns}
      rows={p.rows}
      rowKey={(r) => r.key}
      caption={p.caption}
      totals={totals}
      searchable
      searchPlaceholder={`Search ${p.nameHeader.toLowerCase()}`}
      exportName={`${p.reportKey}-${view}`}
      emptyTitle={p.emptyTitle ?? "No data for this period"}
      emptyDescription={p.emptyDescription ?? "Try a wider date range, or check that your ad accounts are connected and synced."}
    />
  );
}
