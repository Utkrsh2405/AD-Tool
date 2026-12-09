/** Tiny inline trend line; colours come from theme tokens. */
export function Sparkline({ data, className }: { data?: number[]; className?: string }) {
  if (!data || data.length < 2 || data.every((v) => v === 0)) return <span className="text-muted">-</span>;
  const w = 64, h = 20, max = Math.max(...data), min = Math.min(...data), span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Spend trend, last 7 days" className={className}>
      <polyline points={pts} fill="none" stroke="hsl(var(--accent))" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
