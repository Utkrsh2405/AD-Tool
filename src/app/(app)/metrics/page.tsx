import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { hasRole } from "@/server/rbac";
import { METRICS } from "@/lib/metrics/registry";
import { MetricBuilder, type SavedMetric } from "@/components/settings/metric-builder";
import { PageHeader } from "@/components/ui/page-header";
import type { VarGroup } from "@/components/formula-editor";

export const dynamic = "force-dynamic";

export default async function MetricsPage() {
  const ctx = await requireOrgContext();
  const rows = await db.customMetric.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "asc" } });

  const saved: SavedMetric[] = rows.map((r) => {
    const raw = (r.variables ?? {}) as Record<string, unknown>;
    const variables: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number") variables[k] = v;
    return { id: r.id, key: r.key, label: r.label, formula: r.formula, format: r.format, description: r.description, variables, isPinned: r.isPinned };
  });

  const byGroup = new Map<string, { key: string; label: string }[]>();
  for (const m of METRICS) byGroup.set(m.group, [...(byGroup.get(m.group) ?? []), { key: m.key, label: m.label }]);
  const groups: VarGroup[] = [...byGroup].map(([group, vars]) => ({ group, vars }));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Your own numbers" description="Build a metric from your synced data, such as profit on ad spend, and pin it to your dashboard." />
      <MetricBuilder saved={saved} groups={groups} canEdit={hasRole(ctx.role, "ANALYST")} />
    </div>
  );
}
