import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { isAiConfigured } from "@/server/ai/client";
import { PageHeader } from "@/components/ui/page-header";
import { buttonClass } from "@/components/ui/button";
import { SampleBadge } from "@/components/demo/demo-badge";
import { AiHooksView, type PickerDim } from "@/components/ai-hooks/ai-hooks-view";
import { AccessPanel, type RequestStatus } from "@/components/ai-hooks/access-panel";
import { EnableAiHooks } from "@/components/ai-hooks/enable-ai-hooks";
import { TaggingPanel } from "@/components/ai-hooks/tagging-panel";
import { getAiHooksConfig } from "@/server/ai-hooks/config";
import { allDimensions, loadRealView, type PlatformFilter } from "@/server/ai-hooks/data";
import { sampleTables } from "@/server/ai-hooks/sample";
import { isValidDay, presetRange } from "@/server/analytics/filters";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Hooks | Creative Manager" };

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AiHooksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireOrgContext();
  const [cfg, dims, latest, configured] = await Promise.all([
    getAiHooksConfig(ctx.orgId),
    allDimensions(ctx.orgId),
    db.hookAccessRequest.findFirst({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, select: { status: true } }),
    isAiConfigured(),
  ]);
  const from = first(sp.from);
  const to = first(sp.to);
  const range = isValidDay(from) && isValidDay(to) && from <= to ? { from, to } : presetRange("30d", "Asia/Kolkata", new Date());
  const p = first(sp.platform);
  const platform: PlatformFilter = p === "META" || p === "GOOGLE" ? p : "ALL";
  const sample = first(sp.mode) === "sample";
  const isAdmin = hasRole(ctx.role, "ADMIN");
  const canMarketer = hasRole(ctx.role, "MARKETER");
  const picker: PickerDim[] = dims.map((d) => ({ key: d.key, label: d.label, source: d.source, isCustom: Boolean(d.isCustom) }));
  const description = "See which creative styles earn the best return, based on what the AI sees in your ad pictures and text.";

  if (sample) {
    const { tables } = sampleTables(dims, platform);
    return (
      <div>
        <PageHeader
          title="AI Hooks" description={description}
          actions={<><SampleBadge /><Link href="/creative-manager/hooks/ai" className={buttonClass("secondary")}>Leave sample</Link></>}
        />
        <div role="note" className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <strong className="font-medium">Sample data.</strong> These are made-up ads so you can see how AI Hooks looks. They are not your ads and not real AI results.
        </div>
        <AiHooksView isSample dims={picker} tables={tables} platform={platform} canAddDimension={canMarketer} />
      </div>
    );
  }

  if (!cfg.enabled) {
    const status: RequestStatus = latest?.status ?? "NONE";
    return (
      <div className="space-y-4">
        <PageHeader title="AI Hooks" description={description} />
        <AccessPanel status={status} sampleHref="/creative-manager/hooks/ai?mode=sample" />
        <EnableAiHooks enabled={false} isAdmin={isAdmin} />
      </div>
    );
  }

  const real = await loadRealView(ctx.orgId, range, platform, dims);
  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Hooks" description={description}
        actions={
          <>
            <Link href="/creative-manager/agent" className={buttonClass("secondary")}>Creative Agent</Link>
            <Link href="/creative-manager/hooks/ai?mode=sample" className={buttonClass("ghost")}>Preview sample data</Link>
          </>
        }
      />
      <TaggingPanel initial={cfg.tagging} configured={configured} canRun={canMarketer} />
      {real.creativesTagged === 0 ? (
        <div role="status" className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">
          No creatives are tagged yet. Press Run tagging above. Until then you can <Link href="/creative-manager/hooks/ai?mode=sample" className="text-accent underline">preview sample data</Link>.
        </div>
      ) : (
        <AiHooksView isSample={false} dims={picker} tables={real.tables} platform={platform} canAddDimension={canMarketer} coverage={{ adsWithSpend: real.adsWithSpend, adsTagged: real.adsTagged }} />
      )}
      <EnableAiHooks enabled isAdmin={isAdmin} />
    </div>
  );
}
