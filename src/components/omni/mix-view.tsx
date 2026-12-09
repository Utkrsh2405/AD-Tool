import { formatInr } from "@/lib/format";
import { MIX_DISCLAIMER, type MixShare } from "@/lib/omni/media-mix";
import { DemoBadge } from "@/components/demo/demo-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PieChart } from "lucide-react";

function Bar({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-surface2" role="img" aria-label={label}>
      <div className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

export function MixView({ rows, isDemo }: { rows: MixShare[]; isDemo: boolean }) {
  if (rows.length === 0) {
    return <EmptyState icon={PieChart} title="No ad spend in this period" description="Connect Meta or Google Ads, or pick a longer date range, to see how your spend splits." />;
  }
  return (
    <div className="space-y-4">
      <p className="rounded-lg border border-border bg-surface2 p-3 text-sm text-muted">{MIX_DISCLAIMER}</p>
      {isDemo && <DemoBadge />}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.key} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-baseline justify-between"><h3 className="font-semibold">{r.label}</h3><span className="text-sm text-muted">{r.spendSharePct}% of spend</span></div>
            <p className="mt-1 text-2xl font-semibold">{formatInr(r.spend)}</p>
            <div className="mt-3 space-y-2 text-xs text-muted">
              <div><div className="mb-1">Share of spend</div><Bar pct={r.spendSharePct} label={`${r.label} share of spend ${r.spendSharePct} percent`} /></div>
              <div><div className="mb-1">Share of sales it reports</div><Bar pct={r.revenueSharePct} label={`${r.label} share of reported sales ${r.revenueSharePct} percent`} /></div>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <div><dt className="text-xs text-muted">Reported sales</dt><dd>{formatInr(r.revenue)}</dd></div>
              <div><dt className="text-xs text-muted">ROAS</dt><dd>{r.roas === null ? "-" : `${r.roas}x`}</dd></div>
              <div><dt className="text-xs text-muted">Sales vs spend share</dt><dd>{r.index === null ? "-" : `${r.index}x`}</dd></div>
            </dl>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">Sales vs spend share above 1x means a platform reports a bigger slice of sales than the slice of budget it uses. This is a reported comparison, not proof it caused those sales.</p>
    </div>
  );
}
