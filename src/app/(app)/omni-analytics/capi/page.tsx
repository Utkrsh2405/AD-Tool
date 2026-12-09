import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DemoBadge } from "@/components/demo/demo-badge";
import { getCapiState } from "@/server/omni/queries";
import { resolveRange } from "@/server/omni/range";
import { RangeLinks } from "@/components/omni/range-links";
import { CapiSetup } from "@/components/omni/capi-setup";
import { timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

const TONE = { good: "success", ok: "warning", low: "danger", unknown: "neutral" } as const;
const WORD = { good: "Good", ok: "Fair", low: "Low", unknown: "Not measurable yet" } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const r = await resolveRange(ctx.orgId, await searchParams);
  const s = await getCapiState(ctx.orgId, r.from, r.to);
  const steps = [
    { done: s.metaConnected, text: "Meta Ads account connected" },
    { done: !!s.pixelId, text: s.pixelFromAdAccount ? "Pixel ID found on your ad account" : "Pixel ID added" },
    { done: s.hasToken, text: "Access token saved (encrypted)" },
    { done: !!s.testEventCode, text: "Test event code added (optional, for checking in Meta)" },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="Conversions API" description="Check that your store can send clean purchase signals to Meta." actions={<Badge tone="soon">Simulated</Badge>} />
      <Card>
        <h2 className="font-semibold">What is the Conversions API?</h2>
        <p className="mt-1 text-sm text-muted">Browsers and phones often block the Meta pixel, so some purchases never reach Meta. The Conversions API sends each purchase straight from your store instead. The more customer details travel with it, the better Meta can match a sale to the person who saw your ad. Meta calls this Event Match Quality.</p>
        <p className="mt-2 text-sm text-warning">AdPilot does not send live events to Meta yet. This page shows your readiness and records simulated test events only. We do not show a Meta score because we cannot read one yet.</p>
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">Setup checklist {s.isDemo && <DemoBadge className="ml-2" />}</h2>
        <ol className="mb-4 space-y-1 text-sm">
          {steps.map((x) => <li key={x.text} className="flex items-center gap-2"><Badge tone={x.done ? "success" : "neutral"}>{x.done ? "Done" : "To do"}</Badge>{x.text}</li>)}
        </ol>
        <CapiSetup pixelId={s.pixelId ?? ""} testEventCode={s.testEventCode ?? ""} hasToken={s.hasToken} canEdit={hasRole(ctx.role, "ADMIN")} canSend={hasRole(ctx.role, "MARKETER")}
          sendDisabledReason={s.isDemo ? null : "Live sending to Meta is not switched on yet. Test events can only be simulated on demo data."} />
      </Card>
      <Card>
        <h2 className="font-semibold">How well could your orders be matched?</h2>
        <p className="mb-3 text-sm text-muted">Based on {s.orders} orders in the selected period. Coverage is how many orders have each detail on file, not a score from Meta.</p>
        <RangeLinks base="/omni-analytics/capi" {...r} />
        <ul className="divide-y divide-border">
          {s.tips.map((t) => (
            <li key={t.param} className="py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{t.label}</span>
                <span className="flex items-center gap-2"><span className="text-muted">{t.coveragePct === null ? "" : `${t.coveragePct}% of orders`}</span><Badge tone={TONE[t.level]}>{WORD[t.level]}</Badge></span></div>
              <p className="mt-1 text-muted">{t.tip}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Recent test events</h2>
        {s.log.length === 0 ? <p className="text-sm text-muted">No test events yet.</p> : (
          <ul className="space-y-1 text-sm">{s.log.map((l) => <li key={l.id} className="flex flex-wrap items-center gap-2"><Badge tone="soon">{l.simulated ? "Simulated" : "Sent"}</Badge>{l.summary}<span className="text-xs text-muted">{timeAgo(l.createdAt)}</span></li>)}</ul>
        )}
      </Card>
    </div>
  );
}
