import Link from "next/link";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import type { Role } from "@prisma/client";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { PLATFORM_LABEL } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import { DEFAULT_KPI_KEYS, METRICS } from "@/lib/metrics/registry";
import { evaluateCustomMetrics } from "@/lib/formula";
import type { MetricValues, OverviewData, SeriesPoint } from "@/lib/metrics/types";
import { loadCustomMetrics, loadLayout, loadOverview } from "./load";
import type { KpiItem } from "./kpi-card";
import { KpiGrid } from "./kpi-grid";
import { TrendChart, type ChartMetric } from "./trend-chart";
import { ChannelTable } from "./channel-table";
import { SpendMix } from "./spend-mix";
import { IndiaPanel } from "./india-panel";
import { PacingPanel } from "./pacing-panel";
import { pick } from "./fmt";
import { buildInsights } from "./insights";
import { InsightsStrip } from "./insights-strip";
import { DemoRibbon, OnboardingCard, loadSetupState } from "./onboarding-card";
import { DemoCta } from "./demo-cta";
import { EmptyState } from "@/components/ui/empty-state";
import { BarChart3 } from "lucide-react";

interface Props {
  orgId: string;
  role: Role;
  tz: string;
  qs: string;
  indian: boolean;
  uiMode: "SIMPLE" | "PRO";
}

async function loadSyncs(orgId: string) {
  const conns = await db.connection.findMany({ where: { orgId }, select: { id: true, platform: true, displayName: true, status: true }, orderBy: { createdAt: "asc" } });
  const syncs = await Promise.all(
    conns.map((c) => db.syncRun.findFirst({ where: { orgId, connectionId: c.id, status: "SUCCESS" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } })),
  );
  return { conns, syncs };
}

export async function OverviewBody({ orgId, role, tz, qs, indian, uiMode }: Props) {
  const [{ conns, syncs }, customs, layout, setup] = await Promise.all([loadSyncs(orgId), loadCustomMetrics(orgId), loadLayout(orgId), loadSetupState(orgId)]);
  const lastSynced = (
    <Card className="space-y-2">
      <div className="text-sm font-medium">Last synced</div>
      {conns.length === 0 && <p className="text-sm text-muted">Nothing connected yet.</p>}
      {conns.map((c, i) => (
        <div key={c.id} className="flex justify-between text-sm">
          <span>{PLATFORM_LABEL[c.platform]} <span className="text-muted">{c.displayName}</span></span>
          <span className="text-muted">{timeAgo(syncs[i]?.finishedAt)}</span>
        </div>
      ))}
    </Card>
  );

  let data: OverviewData;
  try {
    data = await loadOverview(orgId, tz, qs);
  } catch {
    return (
      <div className="space-y-6">
        <EmptyState icon={BarChart3} title="We could not load your numbers just now" description="This is on our side. Please refresh in a moment. Your data is safe." actions={<Link href="/overview" className={buttonClass("secondary")}>Try again</Link>} />
        {lastSynced}
      </div>
    );
  }

  const hasData = (pick(data.current, "orders") ?? 0) > 0 || (pick(data.current, "ad_spend") ?? 0) > 0 || (pick(data.current, "net_sales") ?? 0) > 0;
  if (!hasData && data.series.every((p) => Object.values(p.values).every((v) => !v))) {
    const broken = conns.some((c) => c.status === "NEEDS_REAUTH" || c.status === "ERROR");
    return (
      <div className="space-y-6">
        {setup.demo && <DemoRibbon />}
        <OnboardingCard s={setup} />
        <EmptyState
          icon={BarChart3}
          title="No numbers for this period"
          description={broken
            ? "One of your connections needs attention, so no data is coming in. Reconnect it to continue."
            : conns.length
              ? "Your first numbers appear once the first sync finishes. If you have already synced, try a wider date range."
              : "Connect your store to see sales, or look around with sample data first."}
          actions={<>
            <Link href={conns.length ? "/settings/connections" : "/onboarding"} className={buttonClass("primary")}>{broken ? "Fix connections" : conns.length ? "View connections" : "Start setup"}</Link>
            {!setup.demo && <DemoCta variant="secondary" />}
          </>}
        />
        {lastSynced}
      </div>
    );
  }

  // Built-in + custom values for current, previous and every day of both series.
  const withCustom = (v: MetricValues): MetricValues => (customs.length ? { ...v, ...evaluateCustomMetrics(customs, v) } : v);
  const cur = withCustom(data.current);
  const prev = data.previous ? withCustom(data.previous) : undefined;
  const mapSeries = (s: SeriesPoint[] | undefined) => s?.map((p) => ({ date: p.date, values: withCustom(p.values) }));
  const series = mapSeries(data.series) ?? [];
  const compareSeries = mapSeries(data.compareSeries);

  const items: KpiItem[] = [
    ...METRICS.map((m) => ({ key: m.key, label: m.label, description: m.description, format: m.format, higherIsBetter: m.higherIsBetter, custom: false, group: m.group })),
    ...customs.map((c) => ({ key: c.key, label: c.label, description: c.description ?? `Custom formula: ${c.formula}`, format: c.format, higherIsBetter: !/cost|cpa|cac|cpc|cpm|rto|refund|return|discount|per_order|per_customer|spend/i.test(`${c.key} ${c.label}`), custom: true, group: "custom" })),
  ].map((m) => ({ ...m, value: cur[m.key] ?? null, previous: prev?.[m.key] ?? null, spark: series.map((p) => p.values[m.key] ?? null) }));

  const known = new Set(items.map((i) => i.key));
  const pinned = customs.filter((c) => c.isPinned).map((c) => c.key);
  const proKeys = [...DEFAULT_KPI_KEYS, ...pinned, ...METRICS.map((m) => m.key), ...customs.map((c) => c.key)];
  const base = layout.kpiKeys ?? (uiMode === "PRO" ? proKeys : DEFAULT_KPI_KEYS);
  const initialKeys = [...new Set(base)].filter((k) => known.has(k));

  const chartMetrics: ChartMetric[] = items.map((i) => ({ key: i.key, label: i.label, format: i.format }));
  const chart = layout.chart ?? { primary: "net_sales", secondary: "ad_spend", showMer: false };
  const canEdit = hasRole(role, "ANALYST");
  const insights = buildInsights({ current: cur, previous: prev, pacing: data.pacing, indian });

  return (
    <div className="space-y-6">
      {setup.demo && <DemoRibbon />}
      <OnboardingCard s={setup} />
      <InsightsStrip items={insights} />
      <KpiGrid items={items} initialKeys={initialKeys} defaultKeys={DEFAULT_KPI_KEYS} indian={indian} hasCompare={!!data.previous} canEdit={canEdit} />
      <TrendChart series={series} compareSeries={compareSeries} metrics={chartMetrics} initial={chart} indian={indian} canEdit={canEdit} />
      <ChannelTable byChannel={data.byChannel} total={cur} channels={data.filters.channels} indian={indian} />
      <div className="grid gap-4 lg:grid-cols-2">
        <SpendMix bySpendCategory={data.bySpendCategory} current={cur} indian={indian} />
        <PacingPanel pacing={data.pacing} indian={indian} />
      </div>
      <IndiaPanel paymentSplit={data.paymentSplit} topStates={data.topStates} current={cur} indian={indian} />
      {lastSynced}
    </div>
  );
}
