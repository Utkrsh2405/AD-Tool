"use server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { METRIC_BY_KEY } from "@/lib/metrics/registry";

export type ActionResult = { ok: true } | { ok: false; error: string };
const DENIED: ActionResult = { ok: false, error: "You need analyst access to change the dashboard." };
const FAILED: ActionResult = { ok: false, error: "We could not save that. Please try again." };

export interface ChartPrefs {
  primary: string;
  secondary: string | null;
  showMer: boolean;
}

/** The org-wide default dashboard, created lazily. */
async function defaultDashboard(orgId: string, ownerId: string) {
  const existing = await db.dashboard.findFirst({ where: { orgId, isDefault: true }, select: { id: true } });
  if (existing) return existing;
  return db.dashboard.create({ data: { orgId, name: "Overview", isDefault: true, ownerId }, select: { id: true } });
}

export async function setUiMode(mode: "SIMPLE" | "PRO"): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (mode !== "SIMPLE" && mode !== "PRO") return FAILED;
  try {
    await db.user.update({ where: { id: ctx.userId }, data: { uiMode: mode } });
    revalidatePath("/overview");
    return { ok: true };
  } catch {
    return FAILED;
  }
}

async function validKeys(orgId: string, keys: string[]): Promise<string[]> {
  const custom = await db.customMetric.findMany({ where: { orgId }, select: { key: true } });
  const allowed = new Set([...Object.keys(METRIC_BY_KEY), ...custom.map((c) => c.key)]);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of keys) {
    if (typeof k === "string" && allowed.has(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out.slice(0, 40);
}

/** Saves card order (x = position) and, optionally, the chart metric choice. */
export async function saveLayout(input: { keys?: string[]; chart?: ChartPrefs }): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ANALYST")) return DENIED;
  try {
    const dash = await defaultDashboard(ctx.orgId, ctx.userId);
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    if (input.keys) {
      const keys = await validKeys(ctx.orgId, input.keys);
      if (keys.length === 0) return { ok: false, error: "Pick at least one number to show." };
      ops.push(db.dashboardWidget.deleteMany({ where: { dashboardId: dash.id, type: "KPI" } }));
      ops.push(db.dashboardWidget.createMany({ data: keys.map((k, i) => ({ dashboardId: dash.id, type: "KPI", metricKeys: [k], x: i, y: 0, w: 1, h: 1 })) }));
    }
    if (input.chart) {
      const c = await validKeys(ctx.orgId, [input.chart.primary, ...(input.chart.secondary ? [input.chart.secondary] : [])]);
      if (c.length) {
        ops.push(db.dashboardWidget.deleteMany({ where: { dashboardId: dash.id, type: "LINE" } }));
        ops.push(
          db.dashboardWidget.create({
            data: { dashboardId: dash.id, type: "LINE", metricKeys: c, config: { showMer: !!input.chart.showMer }, x: 0, y: 1, w: 3, h: 2 },
          }),
        );
      }
    }
    await db.$transaction(ops);
    revalidatePath("/overview");
    return { ok: true };
  } catch {
    return FAILED;
  }
}

export async function resetLayout(): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ANALYST")) return DENIED;
  try {
    const dash = await db.dashboard.findFirst({ where: { orgId: ctx.orgId, isDefault: true }, select: { id: true } });
    if (dash) await db.dashboardWidget.deleteMany({ where: { dashboardId: dash.id } });
    revalidatePath("/overview");
    return { ok: true };
  } catch {
    return FAILED;
  }
}
