"use client";
import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import type { MetricFormat, SeriesPoint } from "@/lib/metrics/types";
import { saveLayout, type ChartPrefs } from "@/app/(app)/overview/actions";
import { formatInr } from "@/lib/format";
import { toast } from "@/components/ui/toast";
import { deltaPct, formatMetric } from "./fmt";
import { formatDay } from "./presets";
import { ACCENT, GRID, MUTED, PALETTE } from "./palette";

export interface ChartMetric {
  key: string;
  label: string;
  format: MetricFormat;
}
interface Props {
  series: SeriesPoint[];
  compareSeries?: SeriesPoint[];
  metrics: ChartMetric[];
  initial: ChartPrefs;
  indian: boolean;
  canEdit: boolean;
}

function axisTick(format: MetricFormat, indian: boolean) {
  return (v: number) => (format === "inr" ? formatInr(v, { compact: true, indian }) : formatMetric(v, format, indian));
}

export function TrendChart({ series, compareSeries, metrics, initial, indian, canEdit }: Props) {
  const [prefs, setPrefs] = useState(initial);
  const [hidden, setHidden] = useState<string[]>([]);
  const toggle = (k: string) => setHidden((h) => (h.includes(k) ? h.filter((x) => x !== k) : [...h, k]));
  const by = useMemo(() => new Map(metrics.map((m) => [m.key, m])), [metrics]);
  const p = by.get(prefs.primary) ?? metrics[0];
  const s = prefs.secondary ? by.get(prefs.secondary) : undefined;
  const mer = by.get("mer");
  const update = (next: ChartPrefs) => {
    setPrefs(next);
    if (canEdit) void saveLayout({ chart: next }).then((r) => { if (!r.ok) toast.error("Could not remember your chart choice."); }).catch(() => toast.error("Could not remember your chart choice."));
  };

  const rows = useMemo(
    () =>
      series.map((pt, i) => ({
        date: pt.date,
        p: p ? pt.values[p.key] ?? null : null,
        s: s ? pt.values[s.key] ?? null : null,
        mer: pt.values.mer ?? null,
        cp: p ? compareSeries?.[i]?.values[p.key] ?? null : null,
        cDate: compareSeries?.[i]?.date,
      })),
    [series, compareSeries, p, s],
  );
  if (!p) return null;
  const sameAxis = !!s && s.format === p.format;
  const hasCompare = !!compareSeries?.length;
  const lastRow = rows[rows.length - 1];
  const firstRow = rows[0];
  const summary = `${p.label}${s ? ` and ${s.label}` : ""} by day, ${series[0]?.date ?? ""} to ${series[series.length - 1]?.date ?? ""}. ` +
    (firstRow && lastRow
      ? `${p.label} went from ${formatMetric(firstRow.p, p.format, indian)} to ${formatMetric(lastRow.p, p.format, indian)}.` +
        (s ? ` ${s.label} went from ${formatMetric(firstRow.s, s.format, indian)} to ${formatMetric(lastRow.s, s.format, indian)}.` : "")
      : "");

  const sel = "rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-fg";
  const opts = metrics.map((m) => (
    <option key={m.key} value={m.key}>{m.label}</option>
  ));

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-label="Trend">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-medium">Trend</h2>
        <select aria-label="Main metric" className={sel} value={p.key} onChange={(e) => update({ ...prefs, primary: e.target.value })}>{opts}</select>
        <select aria-label="Second metric" className={sel} value={prefs.secondary ?? ""} onChange={(e) => update({ ...prefs, secondary: e.target.value || null })}>
          <option value="">No second metric</option>
          {opts}
        </select>
        {mer && (
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" checked={prefs.showMer} onChange={(e) => update({ ...prefs, showMer: e.target.checked })} className="accent-[hsl(var(--accent))]" />
            Show MER
          </label>
        )}
      </div>
      <div role="img" aria-label={summary} className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="date" tickFormatter={formatDay} tick={{ fill: MUTED, fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis yAxisId="l" tickFormatter={axisTick(p.format, indian)} tick={{ fill: MUTED, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
            {s && !sameAxis && <YAxis yAxisId="r" orientation="right" tickFormatter={axisTick(s.format, indian)} tick={{ fill: MUTED, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />}
            {prefs.showMer && mer && <YAxis yAxisId="m" orientation="right" hide domain={[0, "auto"]} />}
            <Tooltip cursor={{ stroke: GRID }} content={<ChartTip p={p} s={s} mer={prefs.showMer ? mer : undefined} indian={indian} />} />
            <Area yAxisId="l" type="monotone" dataKey="p" name={p.label} hide={hidden.includes("p")} stroke={ACCENT} fill={ACCENT} fillOpacity={0.12} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            {hasCompare && <Line hide={hidden.includes("cp")} yAxisId="l" type="monotone" dataKey="cp" name={`${p.label} (earlier)`} stroke={ACCENT} strokeOpacity={0.6} strokeDasharray="4 4" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />}
            {s && <Line hide={hidden.includes("s")} yAxisId={sameAxis ? "l" : "r"} type="monotone" dataKey="s" name={s.label} stroke={PALETTE[1]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />}
            {prefs.showMer && mer && <Line hide={hidden.includes("mer")} yAxisId="m" type="monotone" dataKey="mer" name="MER" stroke={PALETTE[2]} strokeWidth={2} strokeDasharray="2 3" dot={false} connectNulls isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Show or hide lines">
        {[
          { k: "p", label: p.label, color: ACCENT, on: true },
          { k: "cp", label: `${p.label} (earlier)`, color: ACCENT, on: hasCompare },
          { k: "s", label: s?.label ?? "", color: PALETTE[1], on: !!s },
          { k: "mer", label: "MER", color: PALETTE[2], on: prefs.showMer && !!mer },
        ].filter((l) => l.on).map((l) => (
          <button key={l.k} type="button" aria-pressed={!hidden.includes(l.k)} onClick={() => toggle(l.k)}
            className={`inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs transition-opacity ${hidden.includes(l.k) ? "text-muted opacity-50 line-through" : "text-fg"}`}>
            <span className="h-0.5 w-3 rounded" style={{ background: l.color }} aria-hidden />{l.label}
          </button>
        ))}
      </div>
    </section>
  );
}

interface Row { date: string; p: number | null; s: number | null; mer: number | null; cp: number | null; cDate?: string }
function ChartTip({ active, payload, p, s, mer, indian }: TooltipProps<number, string> & { p: ChartMetric; s?: ChartMetric; mer?: ChartMetric; indian: boolean }) {
  const row = payload?.[0]?.payload as Row | undefined;
  if (!active || !row) return null;
  const d = deltaPct(row.p, row.cp);
  return (
    <div className="rounded-lg border border-border bg-card p-2.5 text-xs shadow-lg">
      <div className="mb-1 font-medium">{formatDay(row.date)}</div>
      <div className="tabular-nums">{p.label}: {formatMetric(row.p, p.format, indian)}</div>
      {row.cDate && <div className="tabular-nums text-muted">Earlier ({formatDay(row.cDate)}): {formatMetric(row.cp, p.format, indian)}{d !== null ? ` · ${d >= 0 ? "+" : ""}${d.toFixed(1)}%` : ""}</div>}
      {s && <div className="tabular-nums">{s.label}: {formatMetric(row.s, s.format, indian)}</div>}
      {mer && <div className="tabular-nums">MER: {formatMetric(row.mer, "multiplier", indian)}</div>}
    </div>
  );
}
