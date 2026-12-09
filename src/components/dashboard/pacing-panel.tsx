import Link from "next/link";
import type { PacingRow } from "@/lib/metrics/types";
import { Badge } from "@/components/ui/badge";
import { formatMetric } from "./fmt";

const STATUS = {
  on_track: { tone: "success", label: "On track" },
  over: { tone: "warning", label: "Overspending" },
  under: { tone: "neutral", label: "Underspending" },
  no_target: { tone: "neutral", label: "No target" },
} as const;
const NAME = { TOTAL: "All channels", META: "Meta", GOOGLE: "Google" } as const;

function Row({ r, indian }: { r: PacingRow; indian: boolean }) {
  const budget = r.spendBudget ?? 0;
  const scale = Math.max(budget, r.projectedSpend, r.spendToDate, 1);
  const st = STATUS[r.status];
  const label = `${NAME[r.platform]}: spent ${formatMetric(r.spendToDate, "inr", indian)} of ${formatMetric(budget, "inr", indian)}, heading for ${formatMetric(r.projectedSpend, "inr", indian)}`;
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{NAME[r.platform]}</span>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <div role="img" aria-label={label} className="relative h-2.5 w-full overflow-hidden rounded-full bg-border">
        <div className="h-full rounded-full bg-accent" style={{ width: `${(r.spendToDate / scale) * 100}%` }} />
        <div className="absolute inset-y-0 w-0.5 bg-fg/70" style={{ left: `${Math.min(99.5, (r.projectedSpend / scale) * 100)}%` }} title="Projected month-end spend" />
        <div className="absolute inset-y-0 w-0.5 bg-danger/70" style={{ left: `${Math.min(99.5, (budget / scale) * 100)}%` }} title="Budget" />
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-muted">
        <span>Spent {formatMetric(r.spendToDate, "inr", indian)} of {formatMetric(budget, "inr", indian)}</span>
        <span>Heading for {formatMetric(r.projectedSpend, "inr", indian)}</span>
      </div>
      {r.revenueTarget !== null && (
        <div className="text-xs tabular-nums text-muted">
          Sales {formatMetric(r.revenueToDate, "inr", indian)} of {formatMetric(r.revenueTarget, "inr", indian)} · heading for {formatMetric(r.projectedRevenue, "inr", indian)}
        </div>
      )}
    </li>
  );
}

export function PacingPanel({ pacing, indian }: { pacing: PacingRow[]; indian: boolean }) {
  const set = pacing.filter((r) => r.status !== "no_target" && r.spendBudget !== null);
  const elapsed = pacing[0]?.elapsed;
  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm" aria-label="Budget pacing">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-medium">Budget this month</h2>
        {elapsed !== undefined && <span className="text-xs tabular-nums text-muted">{Math.round(elapsed * 100)}% of month gone</span>}
      </div>
      {set.length === 0 ? (
        <p className="text-sm text-muted">
          Set a monthly budget to see if you are on pace. <Link href="/settings/targets" className="text-accent hover:underline">Set monthly targets</Link>
        </p>
      ) : (
        <ul className="space-y-4">
          {set.map((r) => (
            <Row key={r.platform} r={r} indian={indian} />
          ))}
        </ul>
      )}
    </section>
  );
}
