import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SampleBadge } from "@/components/demo/demo-badge";
import { ConfidenceDots } from "@/components/ai-hooks/confidence-dots";
import { formatInr } from "@/lib/format";
import type { StoredBrief } from "@/server/creative-agent/service";

const PRIORITY = { high: { label: "Do first", tone: "success" }, medium: { label: "Next", tone: "neutral" }, low: { label: "Later", tone: "neutral" } } as const;
const KIND = { WINNER: "Works well", LOSER: "Works poorly", TEST_MORE: "Worth testing" } as const;

/** Renders the weekly direction. Numbers come from `evidence` (computed in code); the text is the AI's (or sample) wording. */
export function BriefView({ stored }: { stored: StoredBrief }) {
  const { brief } = stored;
  return (
    <div className="space-y-4">
      <Card className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{brief.headline}</h2>
          {stored.isSample && <SampleBadge />}
        </div>
        <p className="text-xs text-muted">Week of {stored.weekOf}. {stored.isSample ? "This text is a built-in sample, not a real AI answer. " : "Written by AI from your AI Hooks numbers. "}{stored.note ?? ""}</p>
      </Card>
      <ol className="space-y-3">
        {brief.recommendations.map((r, i) => {
          const p = PRIORITY[r.priority];
          return (
            <li key={i}>
              <Card className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-medium">{i + 1}. {r.title}</h3>
                  <Badge tone={p.tone}>{p.label}</Badge>
                </div>
                <p className="text-sm">{r.action}</p>
                <p className="text-sm text-muted">{r.why}</p>
                <div className="rounded-lg border border-border bg-surface2 p-3">
                  <p className="mb-2 text-xs font-medium text-muted">Based on these numbers from your ads</p>
                  <ul className="space-y-2">
                    {r.evidence.map((e) => (
                      <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                        <span><span className="font-medium">{e.dimensionLabel}: {e.value}</span> <span className="text-xs text-muted">({KIND[e.kind]})</span></span>
                        <span className="tabular-nums text-muted">
                          Return {e.roas.toFixed(1)}x vs {e.baselineRoas.toFixed(1)}x average, {e.adsCount} ad{e.adsCount === 1 ? "" : "s"}, {Math.round(e.spendShare * 100)}% of spend ({formatInr(e.spend, { compact: true })})
                        </span>
                        <ConfidenceDots c={e.confidence} />
                      </li>
                    ))}
                  </ul>
                </div>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
