import { Badge } from "@/components/ui/badge";
import { formatInr } from "@/lib/format";
import type { Preview } from "@/server/product-stoploss/actions";
import type { PlanStatus } from "@/server/product-stoploss/core";

const TAG: Record<PlanStatus, { tone: "danger" | "success" | "neutral" | "warning"; label: string }> = {
  WOULD_EXCLUDE: { tone: "danger", label: "Would remove" },
  OVER_CAP: { tone: "warning", label: "Over the cap, kept" },
  EXEMPT: { tone: "success", label: "On never-remove list" },
  ALREADY_EXCLUDED: { tone: "neutral", label: "Already removed" },
  ALREADY_PENDING: { tone: "neutral", label: "Already waiting" },
  KEPT_BY_RULE: { tone: "success", label: "Protected by rule" },
};

/** Dry-run result. Saved spend is always labelled as an estimate. */
export function PreviewResult({ preview }: { preview: Preview }) {
  return (
    <section aria-label="Dry run result" className="space-y-2 rounded-lg border border-border bg-surface2 p-3">
      <p className="text-sm font-medium text-fg">{preview.note}</p>
      {preview.wouldRemove > 0 && (
        <p className="text-xs text-muted">
          Estimated spend saved over the next 7 days: <strong className="text-fg">{formatInr(preview.totalSaved)}</strong> (estimate, based on the last 7 days of spend).
          Cap allows {preview.cap} removed at once; {preview.excludedNow} removed now.
        </p>
      )}
      {preview.items.length > 0 && (
        <ul className="max-h-56 divide-y divide-border overflow-auto rounded-lg border border-border bg-card">
          {preview.items.map((i) => (
            <li key={i.productId} className="space-y-0.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium text-fg">{i.title}</span>
                <Badge tone={TAG[i.status].tone}>{TAG[i.status].label}</Badge>
              </div>
              <p className="text-xs text-muted">{i.why}</p>
              {i.status === "WOULD_EXCLUDE" && <p className="text-xs text-muted">Estimated saving: {formatInr(i.savedEstimate)} over 7 days</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
