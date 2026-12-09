"use client";
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis, type TooltipProps } from "recharts";
import type { MetricFormat } from "@/lib/metrics/types";
import { cn } from "@/lib/utils";
import { InfoTip } from "./info-tip";
import { deltaPct, deltaTone, formatMetric } from "./fmt";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

export interface KpiItem {
  key: string;
  label: string;
  description: string;
  format: MetricFormat;
  higherIsBetter: boolean;
  custom: boolean;
  group: string;
  value: number | null;
  previous: number | null;
  /** One value per day in the current range. */
  spark: (number | null)[];
}

const PILL = {
  good: "bg-success/10 text-success",
  bad: "bg-danger/10 text-danger",
  flat: "bg-surface2 text-muted",
} as const;
const STROKE = { good: "hsl(var(--success))", bad: "hsl(var(--danger))", flat: "hsl(var(--accent))" } as const;

export function KpiCard({ item, indian, hasCompare }: { item: KpiItem; indian: boolean; hasCompare: boolean }) {
  const delta = hasCompare ? deltaPct(item.value, item.previous) : null;
  const tone = deltaTone(delta, item.higherIsBetter);
  const Arrow = delta === null || Math.abs(delta) < 0.05 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const data = item.spark.map((v, i) => ({ i, v }));
  const nums = item.spark.filter((v): v is number => v !== null);
  const hasSpark = nums.length > 1;
  const valueText = formatMetric(item.value, item.format, indian);
  const earlier = hasCompare && item.previous !== null ? formatMetric(item.previous, item.format, indian) : null;
  return (
    <div className="group flex min-h-[116px] flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-sm transition-all duration-150 hover:-translate-y-px hover:border-accent/40 hover:shadow-md">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <span className="truncate">{item.label}</span>
        <InfoTip text={item.description} />
        {item.custom && <span className="ml-auto rounded bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent">Custom</span>}
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-2xl font-semibold tabular-nums tracking-tight">{valueText}</div>
          <div className="mt-1 flex items-center gap-1.5 text-xs tabular-nums">
            {delta !== null && <span className="sr-only">{`${Math.abs(delta).toFixed(1)} percent ${delta >= 0 ? "up" : "down"}, ${tone === "good" ? "better" : tone === "bad" ? "worse" : "no real change"}.`}</span>}
            {delta !== null ? (
              <span aria-hidden="true" className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium", PILL[tone])}>
                <Arrow size={12} />{Math.abs(delta).toFixed(1)}%
              </span>
            ) : hasCompare ? <span className="text-muted">No earlier data</span> : null}
            {earlier && <span className="hidden text-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 sm:inline">was {earlier}</span>}
          </div>
        </div>
        <div className="h-10 w-20 shrink-0 sm:w-24" aria-hidden="true">
          {hasSpark && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <YAxis hide domain={["auto", "auto"]} />
                <Tooltip cursor={false} isAnimationActive={false} content={<SparkTip format={item.format} indian={indian} />} />
                <Line type="monotone" dataKey="v" stroke={STROKE[tone]} strokeWidth={1.75} dot={false} activeDot={{ r: 3 }} isAnimationActive={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}

function SparkTip({ active, payload, format, indian }: TooltipProps<number, string> & { format: MetricFormat; indian: boolean }) {
  const v = payload?.[0]?.payload?.v as number | null | undefined;
  if (!active || v === undefined) return null;
  return <div className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px] tabular-nums shadow-md">Day {Number(payload?.[0]?.payload?.i) + 1}: {formatMetric(v, format, indian)}</div>;
}
