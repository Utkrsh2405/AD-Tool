import { Suspense } from "react";
import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { parseFilters, resolveCompareRange } from "@/lib/metrics/registry";
import { FiltersBar } from "@/components/dashboard/filters-bar";
import { ExcludedNote } from "@/components/dashboard/excluded-note";
import { OverviewBody } from "@/components/dashboard/overview-body";
import { ExcludedSkeleton, OverviewSkeleton } from "@/components/dashboard/skeletons";
import { filtersKey } from "@/components/dashboard/load";
import { PageHeader } from "@/components/ui/page-header";
import { formatRange, todayIn } from "@/components/dashboard/presets";
import { SyncStatusSlot, WidgetsSection, WidgetsSkeleton } from "@/components/dashboard/widgets/widgets-section";

export const dynamic = "force-dynamic";

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  const [org, user] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: ctx.orgId }, select: { timezone: true, indianNumbering: true } }),
    db.user.findUnique({ where: { id: ctx.userId }, select: { uiMode: true } }),
  ]);
  const filters = parseFilters(sp, org.timezone);
  const qs = filtersKey(sp, org.timezone);
  const cmp = resolveCompareRange(filters);
  const uiMode = user?.uiMode ?? "SIMPLE";

  return (
    <div className="space-y-5">
      <PageHeader title="Overview" description={`How your store and ads are doing, ${formatRange({ from: filters.from, to: filters.to })}.`}
        actions={<Suspense fallback={null}><SyncStatusSlot orgId={ctx.orgId} /></Suspense>} />
      <FiltersBar filters={filters} tz={org.timezone} today={todayIn(org.timezone)} compareText={cmp ? formatRange(cmp) : null} uiMode={uiMode}>
        <Suspense fallback={<ExcludedSkeleton />}>
          <ExcludedNote orgId={ctx.orgId} tz={org.timezone} qs={qs} indian={org.indianNumbering} />
        </Suspense>
      </FiltersBar>
      <Suspense key={qs + uiMode} fallback={<OverviewSkeleton />}>
        <OverviewBody orgId={ctx.orgId} role={ctx.role} tz={org.timezone} qs={qs} indian={org.indianNumbering} uiMode={uiMode} />
      </Suspense>
      <Suspense key={"w" + qs} fallback={<WidgetsSkeleton />}>
        <WidgetsSection orgId={ctx.orgId} tz={org.timezone} qs={qs} indian={org.indianNumbering} />
      </Suspense>
    </div>
  );
}
