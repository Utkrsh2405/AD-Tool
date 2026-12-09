"use client";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface TrendPoint {
  date: string;
  spend: number;
  roas: number | null;
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Spend and ROAS for the last 14 days">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.1} />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} />
          <YAxis yAxisId="l" tick={{ fontSize: 11 }} width={48} />
          <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} width={36} />
          <Tooltip />
          <Bar yAxisId="l" dataKey="spend" name="Spend (₹)" fill="hsl(var(--accent))" radius={[3, 3, 0, 0]} />
          <Line yAxisId="r" dataKey="roas" name="ROAS" stroke="hsl(var(--success))" strokeWidth={2} dot={false} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
