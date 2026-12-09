"use client";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { MetricFormat } from "@/lib/metrics/types";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/dashboard/info-tip";
import { deltaPct, deltaTone, formatMetric } from "@/components/dashboard/fmt";

export interface SplitKpi {
  key: string;
  label: string;
  description: string;
  format: MetricFormat;
  higherIsBetter: boolean;
  value: number | null;
  previous: number | null;
  meta: number | null;
  google: number | null;
  /** Labels for the split lines, e.g. "Meta reported". */
  metaLabel?: string;
  googleLabel?: string;
  note?: string;
  spark: (number | null)[];
}

const PILL = { good: "bg-success/10 text-success", bad: "bg-danger/10 text-danger", flat: "bg-surface2 text-muted" } as const;
const STROKE = { good: "hsl(var(--success))", bad: "hsl(var(--danger))", flat: "hsl(var(--accent))" } as const;

/** KPI card with a Meta / Google split under the headline number, a delta pill and a sparkline. */
export function SplitKpiCard({ item, indian, hasCompare }: { item: SplitKpi; indian: boolean; hasCompare: boolean }) {
  const delta = hasCompare ? deltaPct(item.value, item.previous) : null;
  const tone = deltaTone(delta, item.higherIsBetter);
  const Arrow = delta === null || Math.abs(delta) < 0.05 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const nums = item.spark.filter((v): v is number => v !== null);
  const data = item.spark.map((v, i) => ({ i, v }));
  const f = (v: number | null) => formatMetric(v, item.format, indian);
  const summary = `${item.label}: ${f(item.value)}. ${item.metaLabel ?? "Meta"} ${f(item.meta)}, ${item.googleLabel ?? "Google"} ${f(item.google)}.${delta !== null ? ` ${Math.abs(delta).toFixed(1)} percent ${delta >= 0 ? "up" : "down"} on the earlier period.` : ""}`;
  return (
    <div role="group" aria-label={summary} className="flex min-h-[148px] flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <span className="truncate">{item.label}</span>
        <InfoTip text={item.description} />
      </div>
      <div className="mt-2 min-w-0">
        {/* Value gets the full card width (5 cards per row on desktop); the delta and sparkline share the row below it. */}
        <div className="truncate text-2xl font-semibold tabular-nums tracking-tight">{f(item.value)}</div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs tabular-nums" aria-hidden="true">
            {delta !== null ? (
              <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium", PILL[tone])}><Arrow size={12} />{Math.abs(delta).toFixed(1)}%</span>
            ) : hasCompare ? <span className="text-muted">No earlier data</span> : null}
          </div>
          <div className="h-8 w-16 shrink-0" aria-hidden="true">
            {nums.length > 1 && (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data}>
                  <YAxis hide domain={["auto", "auto"]} />
                  <Line type="monotone" dataKey="v" stroke={STROKE[tone]} strokeWidth={1.75} dot={false} isAnimationActive={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs">
        <div><dt className="text-muted">{item.metaLabel ?? "Meta"}</dt><dd className="font-medium tabular-nums">{f(item.meta)}</dd></div>
        <div><dt className="text-muted">{item.googleLabel ?? "Google"}</dt><dd className="font-medium tabular-nums">{f(item.google)}</dd></div>
      </dl>
      {item.note && <p className="mt-1.5 text-[11px] text-muted">{item.note}</p>}
    </div>
  );
}
