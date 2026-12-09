import { cache } from "react";
import { db } from "@/server/db";
import { getOverview } from "@/server/analytics";
import { parseFilters, serializeFilters } from "@/lib/metrics/registry";
import type { CustomMetricDef, MetricFormat, OverviewData } from "@/lib/metrics/types";

/** Request-scoped cache so the filters bar note and the body share one query. */
export const loadOverview = cache(async (orgId: string, tz: string, qs: string): Promise<OverviewData> => {
  const filters = parseFilters(Object.fromEntries(new URLSearchParams(qs)), tz);
  return getOverview(orgId, filters);
});

export function filtersKey(sp: Record<string, string | string[] | undefined>, tz: string): string {
  return serializeFilters(parseFilters(sp, tz));
}

export interface CustomRow extends CustomMetricDef {
  description: string | null;
  isPinned: boolean;
}

const FORMATS: MetricFormat[] = ["inr", "number", "percent", "multiplier"];

export async function loadCustomMetrics(orgId: string): Promise<CustomRow[]> {
  const rows = await db.customMetric.findMany({
    where: { orgId },
    orderBy: [{ isPinned: "desc" }, { createdAt: "asc" }],
    select: { key: true, label: true, formula: true, format: true, description: true, variables: true, isPinned: true },
  });
  return rows.map((r) => {
    const vars = r.variables && typeof r.variables === "object" && !Array.isArray(r.variables) ? (r.variables as Record<string, unknown>) : {};
    const variables: Record<string, number> = {};
    for (const [k, v] of Object.entries(vars)) if (typeof v === "number" && Number.isFinite(v)) variables[k] = v;
    return {
      key: r.key,
      label: r.label,
      formula: r.formula,
      format: (FORMATS as string[]).includes(r.format) ? (r.format as MetricFormat) : "number",
      variables,
      description: r.description,
      isPinned: r.isPinned,
    };
  });
}

export interface SavedLayout {
  kpiKeys: string[] | null;
  chart: { primary: string; secondary: string | null; showMer: boolean } | null;
}

export async function loadLayout(orgId: string): Promise<SavedLayout> {
  const dash = await db.dashboard.findFirst({
    where: { orgId, isDefault: true },
    select: { widgets: { select: { type: true, metricKeys: true, config: true, x: true }, orderBy: { x: "asc" } } },
  });
  if (!dash) return { kpiKeys: null, chart: null };
  const kpis = dash.widgets.filter((w) => w.type === "KPI").map((w) => w.metricKeys[0]).filter((k): k is string => !!k);
  const line = dash.widgets.find((w) => w.type === "LINE");
  const cfg = line?.config && typeof line.config === "object" && !Array.isArray(line.config) ? (line.config as Record<string, unknown>) : {};
  return {
    kpiKeys: kpis.length ? kpis : null,
    chart: line?.metricKeys[0] ? { primary: line.metricKeys[0], secondary: line.metricKeys[1] ?? null, showMer: cfg.showMer === true } : null,
  };
}
