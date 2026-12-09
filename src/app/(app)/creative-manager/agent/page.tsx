import Link from "next/link";
import { Lock } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { isAiConfigured } from "@/server/ai/client";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { SampleBadge } from "@/components/demo/demo-badge";
import { AiNotConfigured } from "@/components/ai/ai-not-configured";
import { BriefView } from "@/components/creative-manager/agent/brief-view";
import { GenerateBriefButton } from "@/components/creative-manager/agent/generate-brief-button";
import { EnableAiHooks } from "@/components/ai-hooks/enable-ai-hooks";
import { getAiHooksConfig } from "@/server/ai-hooks/config";
import { allDimensions, loadRealView } from "@/server/ai-hooks/data";
import { sampleTables } from "@/server/ai-hooks/sample";
import { buildEvidence } from "@/server/creative-agent/evidence";
import { composeBrief, getCachedBrief, weekStartIst } from "@/server/creative-agent/service";
import { presetRange } from "@/server/analytics/filters";

export const dynamic = "force-dynamic";
export const metadata = { title: "Creative Agent | Creative Manager" };

const DESC = "A weekly steer on which creative styles to make more of, built only from your AI Hooks results.";

export default async function CreativeAgentPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  const ctx = await requireOrgContext();
  const cfg = await getAiHooksConfig(ctx.orgId);
  const isAdmin = hasRole(ctx.role, "ADMIN");

  if (mode === "sample") {
    const dims = await allDimensions(ctx.orgId);
    const ev = buildEvidence(sampleTables(dims).tables);
    const stored = await composeBrief(ctx.orgId, ev, true);
    return (
      <div className="space-y-4">
        <PageHeader title="Creative Agent" description={DESC} actions={<><SampleBadge /><Link href="/creative-manager/agent" className={buttonClass("secondary")}>Leave sample</Link></>} />
        <div role="note" className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <strong className="font-medium">Sample data.</strong> This direction is built from made-up ads so you can see how the Creative Agent works.
        </div>
        <BriefView stored={stored} />
      </div>
    );
  }

  if (!cfg.enabled) {
    return (
      <div className="space-y-4">
        <PageHeader title="Creative Agent" description={DESC} />
        <Card className="space-y-3">
          <div className="flex items-center gap-2"><Lock size={16} className="text-accent" aria-hidden /><h2 className="font-semibold">Needs AI Hooks first</h2></div>
          <p className="text-sm text-muted">
            The Creative Agent reads which themes, offers and styles earn the best return in your ads, then suggests what to make next.
            It only works from AI Hooks results, so it stays switched off until AI Hooks is on.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/creative-manager/hooks/ai" className={buttonClass("primary")}>Set up AI Hooks</Link>
            <Link href="/creative-manager/agent?mode=sample" className={buttonClass("secondary")}>See a sample direction</Link>
          </div>
        </Card>
        <EnableAiHooks enabled={false} isAdmin={isAdmin} />
      </div>
    );
  }

  const [cached, configured, dims] = await Promise.all([getCachedBrief(ctx.orgId), isAiConfigured(), allDimensions(ctx.orgId)]);
  const real = await loadRealView(ctx.orgId, presetRange("30d", "Asia/Kolkata", new Date()), "ALL", dims);
  const ev = buildEvidence(real.tables);
  const thisWeek = cached && cached.weekOf === weekStartIst() ? cached : null;
  const canRun = hasRole(ctx.role, "MARKETER") && ev.items.length > 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Creative Agent" description={DESC}
        actions={<><Link href="/creative-manager/hooks/ai" className={buttonClass("secondary")}>Open AI Hooks</Link><GenerateBriefButton canRun={canRun} hasBrief={Boolean(thisWeek)} /></>}
      />
      {!configured && <AiNotConfigured />}
      {ev.items.length === 0 && (
        <EmptyState
          title="Not enough tagged ads yet"
          description="The agent needs a few tagged creatives with spend in the last 30 days, with at least two different values to compare. Run tagging in AI Hooks first."
          actions={<Link href="/creative-manager/hooks/ai" className={buttonClass("secondary")}>Go to AI Hooks</Link>}
        />
      )}
      {thisWeek ? <BriefView stored={thisWeek} /> : cached ? (
        <>
          <p className="text-sm text-muted">Showing last week&apos;s direction (week of {cached.weekOf}). Create this week&apos;s when you are ready.</p>
          <BriefView stored={cached} />
        </>
      ) : ev.items.length > 0 ? (
        <EmptyState title="No direction yet" description={`${ev.items.length} clear signals found in the last 30 days. Create this week's direction to turn them into advice.`} />
      ) : null}
    </div>
  );
}
