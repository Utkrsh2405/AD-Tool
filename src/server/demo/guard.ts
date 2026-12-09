import { db } from "@/server/db";

/** Demo connections have an externalId that starts with this prefix and config.demo === true. */
export const DEMO_EXTERNAL_PREFIX = "demo-";

/** Shown whenever a write to an ad platform is simulated instead of sent. */
export const DEMO_NOTE = "Demo mode: no real ad account was changed";

export function isDemoConnection(c: { config: unknown } | null | undefined): boolean {
  const cfg = c?.config;
  return !!cfg && typeof cfg === "object" && !Array.isArray(cfg) && (cfg as Record<string, unknown>).demo === true;
}

export async function isDemoConnectionId(id: string): Promise<boolean> {
  const c = await db.connection.findUnique({ where: { id }, select: { config: true } });
  return isDemoConnection(c);
}

export async function orgHasDemoData(orgId: string): Promise<boolean> {
  const rows = await db.connection.findMany({ where: { orgId }, select: { config: true } });
  return rows.some((r) => isDemoConnection(r));
}

/** Background syncs call this first: demo connections have nothing to fetch, so the run is closed as a success. */
export async function skipIfDemoSync(connectionId: string, syncRunId?: string): Promise<boolean> {
  if (!(await isDemoConnectionId(connectionId))) return false;
  if (syncRunId) {
    await db.syncRun.updateMany({
      where: { id: syncRunId, status: { in: ["QUEUED", "RUNNING"] } },
      data: { status: "SUCCESS", progressPct: 100, error: null, finishedAt: new Date() },
    });
  }
  return true;
}
