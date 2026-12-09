"use client";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

export interface DonutSlice { label: string; value: number; /** CSS colour, e.g. hsl(var(--success)) */ color: string }

/** Reusable donut with a centre label and a text alternative. Colours must be token-based (hsl(var(--x))). */
export function Donut({ slices, centerValue, centerLabel, ariaLabel, size = 144 }: { slices: DonutSlice[]; centerValue: string; centerLabel: string; ariaLabel: string; size?: number }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const data = total > 0 ? slices.filter((s) => s.value > 0) : [{ label: "No data", value: 1, color: "hsl(var(--border))" }];
  return (
    <div role="img" aria-label={ariaLabel} className="relative shrink-0" style={{ width: size, height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="label" innerRadius="68%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={false}>
            {data.map((s) => <Cell key={s.label} fill={s.color} />)}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-semibold tabular-nums leading-none">{centerValue}</span>
        <span className="mt-1 text-[11px] text-muted">{centerLabel}</span>
      </div>
    </div>
  );
}
