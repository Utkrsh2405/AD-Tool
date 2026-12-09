import type { SpendCategory } from "@prisma/client";
import type { MetricValues } from "@/lib/metrics/types";
import { CATEGORY_COLOR, CATEGORY_LABEL } from "./palette";
import { formatMetric, pick } from "./fmt";

const ORDER: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"];

export function SpendMix({ bySpendCategory, current, indian }: { bySpendCategory: Record<SpendCategory, MetricValues>; current: MetricValues; indian: boolean }) {
  const parts = ORDER.map((c) => ({ c, v: pick(bySpendCategory[c], "ad_spend", "spend") ?? 0 })).filter((p) => p.v > 0);
  const total = parts.reduce((a, p) => a + p.v, 0);
  const blended = pick(current, "mer");
  const netSales = pick(current, "filtered_net_sales", "net_sales");
  const perfSpend = pick(current, "performance_spend") ?? pick(bySpendCategory.PERFORMANCE, "ad_spend", "spend");
  const perfMer = pick(current, "true_mer", "performance_mer") ?? (netSales !== null && perfSpend ? netSales / perfSpend : null);
  const summary = total ? parts.map((p) => `${CATEGORY_LABEL[p.c]} ${Math.round((p.v / total) * 100)} percent`).join(", ") : "No ad spend in this period";

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm" aria-label="Where your ad money goes">
      <h2 className="mb-3 text-sm font-medium">Where your ad money goes</h2>
      <div role="img" aria-label={summary} className="flex h-3 w-full overflow-hidden rounded-full bg-border">
        {parts.map((p) => (
          <div key={p.c} style={{ width: `${(p.v / total) * 100}%`, background: CATEGORY_COLOR[p.c] }} />
        ))}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.c} className="flex items-center justify-between tabular-nums">
            <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: CATEGORY_COLOR[p.c] }} aria-hidden="true" />{CATEGORY_LABEL[p.c]}</span>
            <span className="text-muted">{formatMetric(p.v, "inr", indian)} · {Math.round((p.v / total) * 100)}%</span>
          </li>
        ))}
        {parts.length === 0 && <li className="text-muted">No ad spend in this period.</li>}
      </ul>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-border p-3">
          <div className="text-xs text-muted">Blended MER</div>
          <div className="text-lg font-semibold tabular-nums">{formatMetric(blended, "multiplier")}</div>
          <div className="text-xs text-muted">All ad spend</div>
        </div>
        <div className="rounded-lg border border-border p-3">
          <div className="text-xs text-muted">Performance-only MER</div>
          <div className="text-lg font-semibold tabular-nums">{formatMetric(perfMer, "multiplier")}</div>
          <div className="text-xs text-muted">Performance spend only</div>
        </div>
      </div>
    </section>
  );
}
