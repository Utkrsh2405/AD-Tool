"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { BarChart3 } from "lucide-react";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { ACCENT, GRID, MUTED, PALETTE } from "@/components/dashboard/palette";
import type { InsightRow } from "@/server/analytics/product-insights";

type Metric = "spend" | "revenue" | "roas" | "orders";
const METRICS: { id: Metric; label: string; inr: boolean }[] = [
  { id: "spend", label: "Spend", inr: true },
  { id: "revenue", label: "Revenue", inr: true },
  { id: "roas", label: "ROAS", inr: false },
  { id: "orders", label: "Orders", inr: false },
];
const short = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s);

export function AnalyticsChart({ rows }: { rows: InsightRow[] }) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [kind, setKind] = useState<"bar" | "line">("bar");
  const [topN, setTopN] = useState(10);
  const m = METRICS.find((x) => x.id === metric)!;
  const split = metric !== "roas";
  const data = useMemo(
    () =>
      [...rows]
        .sort((a, b) => (b.total[metric] ?? -1) - (a.total[metric] ?? -1))
        .slice(0, topN)
        .map((r) => ({ name: short(r.name), full: r.name, total: r.total[metric] ?? 0, meta: r.meta[metric] ?? 0, google: r.google[metric] ?? 0 })),
    [rows, metric, topN],
  );
  const fmt = (v: number) => (m.inr ? formatInr(v, { compact: true }) : metric === "roas" ? `${formatNumberIndian(v, 2)}x` : formatNumberIndian(v));

  const summary = data.map((d) => `${d.full} ${fmt(d.total)}${split ? ` (Meta ${fmt(d.meta)}, Google ${fmt(d.google)})` : ""}`).join("; ");

  if (!rows.length) return <EmptyState icon={BarChart3} title="Nothing to chart yet" description="Pick a wider date range or clear some filters." />;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1.5"><span className="text-muted">Metric</span>
          <Select aria-label="Chart metric" value={metric} onChange={(e) => setMetric(e.target.value as Metric)} className="w-auto">
            {METRICS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </Select></label>
        <label className="flex items-center gap-1.5"><span className="text-muted">Chart</span>
          <Select aria-label="Chart type" value={kind} onChange={(e) => setKind(e.target.value as "bar" | "line")} className="w-auto">
            <option value="bar">Bars</option><option value="line">Line</option>
          </Select></label>
        <label className="flex items-center gap-1.5"><span className="text-muted">Show top</span>
          <Select aria-label="How many to show" value={topN} onChange={(e) => setTopN(Number(e.target.value))} className="w-auto">
            {[5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select></label>
        <span className="text-xs text-muted">From the rows on this page.</span>
      </div>
      <div className="h-72 w-full" role="img" aria-label={`${kind === "bar" ? "Bar" : "Line"} chart of ${m.label} for the top ${data.length} rows. ${summary}`}>
        <ResponsiveContainer width="100%" height="100%">
          {kind === "bar" ? (
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: MUTED, fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={60} />
              <YAxis tick={{ fill: MUTED, fontSize: 11 }} tickFormatter={fmt} width={56} />
              <Tooltip formatter={(v: number) => fmt(v)} labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""} contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} />
              {/* Recharts 2 ignores children wrapped in a Fragment, so each series is a direct child. */}
              {split && <Legend />}
              {split && <Bar dataKey="meta" name="Meta" stackId="a" fill={PALETTE[0]} isAnimationActive={false} />}
              {split && <Bar dataKey="google" name="Google" stackId="a" fill={PALETTE[1]} isAnimationActive={false} />}
              {!split && <Bar dataKey="total" name={m.label} fill={ACCENT} isAnimationActive={false} />}
            </BarChart>
          ) : (
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="name" tick={{ fill: MUTED, fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={60} />
              <YAxis tick={{ fill: MUTED, fontSize: 11 }} tickFormatter={fmt} width={56} />
              <Tooltip formatter={(v: number) => fmt(v)} labelFormatter={(_, p) => p?.[0]?.payload?.full ?? ""} contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} />
              <Line type="monotone" dataKey="total" name={m.label} stroke={ACCENT} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
