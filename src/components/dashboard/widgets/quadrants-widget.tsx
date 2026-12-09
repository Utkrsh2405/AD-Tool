"use client";
import Link from "next/link";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { formatMetric } from "@/components/dashboard/fmt";
import type { Quadrant } from "@/lib/product/quadrants";
import type { WidgetData } from "@/server/analytics/dashboard-widgets";

const COLOR: Record<Quadrant, string> = {
  BEST_PERFORMERS: "hsl(var(--success))",
  HIGH_GROWTH_POTENTIAL: "hsl(var(--accent))",
  LOW_VISIBILITY: "hsl(var(--warning))",
  POOR_PERFORMERS: "hsl(var(--danger))",
};
const HINT: Record<Quadrant, string> = {
  BEST_PERFORMERS: "High spend, good returns",
  HIGH_GROWTH_POTENTIAL: "Low spend, good returns. Scale these.",
  LOW_VISIBILITY: "Low spend, weak returns",
  POOR_PERFORMERS: "High spend, weak returns",
};

export function QuadrantsWidget({ data, qs, indian }: { data: WidgetData["quadrants"]; qs: string; indian: boolean }) {
  const trend = data.trend.map((t) => ({ label: t.label, ...t.counts }));
  const summary = `Product quadrants: ${data.cards.map((c) => `${c.label} ${c.count} products, ${c.sharePct} percent`).join("; ")}.`;
  const trendSummary = `Weekly trend. ${data.trend.map((t) => `${t.label}: ${data.cards.map((c) => `${c.label} ${t.counts[c.key]}`).join(", ")}`).join(". ")}`;
  return (
    <Card className="space-y-4" aria-label="Product quadrants">
      <div>
        <h2 className="text-sm font-medium">Product quadrants</h2>
        <p className="text-xs text-muted">Every advertised product, sorted by spend (split at {formatInr(data.spendSplit, { compact: true, indian })}, the middle product) and return on ad spend (target {data.roasTarget.toFixed(1)}x).</p>
      </div>
      {data.classified === 0 ? (
        <p className="text-sm text-muted">No product ad spend in this period, so there is nothing to sort yet.</p>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label={summary}>
            {data.cards.map((c) => (
              <li key={c.key} className="rounded-lg border border-border p-3" style={{ borderLeft: `3px solid ${COLOR[c.key]}` }}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{c.label}</span>
                  <span className="text-lg font-semibold tabular-nums">{c.sharePct}%</span>
                </div>
                <div className="text-xs text-muted">{HINT[c.key]}</div>
                <div className="mt-1 text-xs tabular-nums text-muted">{formatNumberIndian(c.count)} products · {formatInr(c.spend, { compact: true, indian })} spent · {formatMetric(c.roas, "multiplier")}</div>
                <Link href={`/product-intelligence/analytics?quadrant=${c.key}&${qs}`} className="mt-1.5 inline-block text-xs font-medium text-accent hover:underline" aria-label={`View ${c.label} products`}>View Products</Link>
              </li>
            ))}
          </ul>
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted">Products per quadrant, by week</h3>
            {trend.length < 2 ? (
              <p className="text-sm text-muted">Pick a range of two weeks or more to see how this changes over time.</p>
            ) : (
              <div className="h-48 w-full" role="img" aria-label={trendSummary}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
                    <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "hsl(var(--muted))" }} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "hsl(var(--muted))" }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} />
                    {data.cards.map((c) => <Line key={c.key} type="monotone" dataKey={c.key} name={c.label} stroke={COLOR[c.key]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
      <Link href={`/product-intelligence/analytics?${qs}`} className={buttonClass("secondary", "w-full sm:w-auto")}>View Products</Link>
    </Card>
  );
}
