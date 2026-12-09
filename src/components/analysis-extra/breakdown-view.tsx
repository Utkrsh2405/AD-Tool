"use client";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { ReportView } from "@/components/data/report-view";
import type { DataColumn } from "@/components/data/types";
import type { BreakdownRow } from "@/lib/breakdowns/analyze";

export function BreakdownView({ tab, tabs, rows, insight, platform, wasted }: {
  tab: string; tabs: { id: string; label: string }[]; rows: BreakdownRow[]; insight: string; platform: string; wasted: number;
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [thr, setThr] = useState(String(wasted));

  function set(k: string, v: string) {
    const n = new URLSearchParams(sp.toString());
    if (v) n.set(k, v); else n.delete(k);
    router.replace(`${path}?${n.toString()}`);
  }
  const label = tabs.find((t) => t.id === tab)?.label ?? "Breakdown";
  const cols: DataColumn<BreakdownRow>[] = [
    { id: "label", header: label, accessor: (r) => r.label },
    { id: "platform", header: "Platform", accessor: (r) => (r.platform === "META" ? "Meta" : "Google"), format: "badge" },
    { id: "spend", header: "Spend", accessor: (r) => r.spend, format: "inr", align: "right", sortable: true },
    { id: "revenue", header: "Revenue", accessor: (r) => r.revenue, format: "inr", align: "right", sortable: true },
    { id: "roas", header: "ROAS", accessor: (r) => r.roas, format: "multiplier", align: "right", sortable: true },
    { id: "conversions", header: "Sales", accessor: (r) => r.conversions, format: "number", align: "right", sortable: true },
    { id: "cpa", header: "Cost per sale", accessor: (r) => r.cpa, format: "inr", align: "right", sortable: true },
    { id: "clicks", header: "Clicks", accessor: (r) => r.clicks, format: "number", align: "right", sortable: true },
    { id: "ctr", header: "CTR", accessor: (r) => r.ctr, format: "percent", ratio: true, align: "right", sortable: true },
    {
      id: "flag", header: "Flag", accessor: (r) => (r.wasted ? "Wasted spend" : ""), sortable: true,
      render: (r) => (r.wasted ? <Badge tone="danger">Wasted spend</Badge> : <span className="text-muted">-</span>),
    },
  ];
  const wastedTotal = rows.filter((r) => r.wasted).reduce((s, r) => s + r.spend, 0);
  return (
    <div className="space-y-4">
      <Tabs label="Breakdown type" items={tabs} value={tab} onChange={(id) => set("tab", id)} />
      <p className="rounded-xl border border-border bg-card p-3 text-sm" role="status">{insight}</p>
      <div className="flex flex-wrap items-end gap-3">
        {tab !== "SEARCH_TERM" && tab !== "KEYWORD" && (
          <label className="text-xs text-muted">Platform
            <Select aria-label="Platform" className="mt-1 block" value={platform} onChange={(e) => set("platform", e.target.value)}>
              <option value="">All platforms</option><option value="META">Meta</option><option value="GOOGLE">Google</option>
            </Select>
          </label>
        )}
        <label className="text-xs text-muted">Flag as wasted when spend is above (Rs) and sales are zero
          <Input aria-label="Wasted spend threshold in rupees" className="mt-1 block w-32" inputMode="numeric" value={thr}
            onChange={(e) => setThr(e.target.value.replace(/[^\d]/g, ""))}
            onBlur={() => set("wasted", thr)} onKeyDown={(e) => { if (e.key === "Enter") set("wasted", thr); }} />
        </label>
        {wastedTotal > 0 && <Badge tone="danger">Rs {Math.round(wastedTotal).toLocaleString("en-IN")} flagged</Badge>}
      </div>
      <ReportView<BreakdownRow>
        reportKey={`breakdown-${tab.toLowerCase()}`} title={label} columns={cols} rows={rows} rowKey={(r) => r.id}
        caption={`${label} breakdown`} exportName={`breakdown-${tab.toLowerCase()}`} searchable
        emptyTitle={`No ${label.toLowerCase()} data yet`}
        emptyDescription="Breakdown data appears after your ad accounts sync with detail turned on. Demo accounts show sample data."
      />
    </div>
  );
}
