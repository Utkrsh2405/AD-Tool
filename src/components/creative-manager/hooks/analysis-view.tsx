"use client";
import { useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ReportView } from "@/components/data/report-view";
import type { DataColumn } from "@/components/data/types";
import { Select } from "@/components/ui/select";
import type { HookRow, SortKey } from "@/server/hooks/analysis";

/** Shared controls. State lives in the URL so views can be shared and survive reloads. */
export function HookControls({ slots, slot, by, sort, showSort = true, showGroup = true }: { slots: { slot: number; name: string }[]; slot: number; by: string; sort: SortKey; showSort?: boolean; showGroup?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    router.replace(`${path}?${n.toString()}`, { scroll: false });
  };
  const lbl = "text-xs text-muted";
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="space-y-1"><span className={lbl}>Hook</span>
        <Select value={String(slot)} onChange={(e) => set("slot", e.target.value === "0" ? "" : e.target.value)} className="w-44">
          <option value="0">All hooks</option>
          {slots.map((s) => <option key={s.slot} value={s.slot}>{s.name}</option>)}
        </Select>
      </label>
      {showGroup && <label className="space-y-1"><span className={lbl}>Group by</span>
        <Select value={by} onChange={(e) => set("by", e.target.value === "slot" ? "" : e.target.value)} className="w-44">
          <option value="slot">Hook and value</option>
          <option value="value">Value only (merge hooks)</option>
        </Select>
      </label>}
      {showSort && (
        <label className="space-y-1"><span className={lbl}>Sort by</span>
          <Select value={sort} onChange={(e) => set("sort", e.target.value === "spend" ? "" : e.target.value)} className="w-44">
            <option value="spend">Spend (high to low)</option>
            <option value="impressions">Impressions (high to low)</option>
            <option value="ctr">Click rate (high to low)</option>
            <option value="cpc">Cost per click (low to high)</option>
          </Select>
        </label>
      )}
    </div>
  );
}

export function AnalysisTable({ rows, clickBasis, slots, slot, by, sort }: { rows: HookRow[]; clickBasis: "link" | "all"; slots: { slot: number; name: string }[]; slot: number; by: string; sort: SortKey }) {
  const columns = useMemo<DataColumn<HookRow>[]>(() => [
    { id: "slot", header: "Hook", accessor: (r) => r.slotName, group: "Hook" },
    { id: "value", header: "Value", accessor: (r) => r.value, group: "Hook" },
    { id: "ads", header: "Ads", accessor: (r) => r.ads, format: "number", group: "Hook" },
    { id: "spend", header: "Spend", accessor: (r) => r.spend, format: "inr", group: "Spend" },
    { id: "impressions", header: "Impressions", accessor: (r) => r.impressions, format: "number", group: "Reach" },
    { id: "clicks", header: clickBasis === "link" ? "Link clicks" : "Clicks", accessor: (r) => r.clicks, format: "number", group: "Reach", defaultVisible: false },
    { id: "ctr", header: clickBasis === "link" ? "CTR (link)" : "CTR (all clicks)", accessor: (r) => r.ctr, format: "percent", ratio: true, group: "Efficiency" },
    { id: "cpc", header: clickBasis === "link" ? "CPC (link)" : "CPC (all clicks)", accessor: (r) => r.cpc, format: "inr", group: "Efficiency" },
  ], [clickBasis]);
  return (
    <div className="space-y-3">
      <HookControls slots={slots} slot={slot} by={by} sort={sort} />
      {clickBasis === "all" && (
        <p role="note" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          Link clicks are not available in your synced data yet, so CTR and CPC use all clicks. Numbers will read slightly higher than Ads Manager.
        </p>
      )}
      <ReportView<HookRow>
        reportKey="creative-hooks" title="Performance by hook" columns={columns} rows={rows} rowKey={(r) => r.key}
        caption="Spend, impressions, click rate and cost per click for each hook value" exportName="hook-analysis"
        searchPlaceholder="Search hooks" emptyTitle="No hook data in this date range" emptyDescription="Try a wider date range, or check that your hook rules find values in your ad names."
      />
    </div>
  );
}
