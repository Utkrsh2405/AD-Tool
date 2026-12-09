import type { Job } from "bullmq";
import type { SyncKind } from "@prisma/client";
import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import { enqueueCatalog, enqueueDueReports, enqueueRules, enqueueSync, getQueue, QUEUE_NAMES } from "@/server/queues";
import { getValidAccessToken } from "@/server/connections/store";

export async function registerSchedules() {
  const q = getQueue(QUEUE_NAMES.SCHEDULER);
  await q.upsertJobScheduler("fanout-intraday", { pattern: "*/15 * * * *" }, { name: "fanout-intraday", data: {} });
  await q.upsertJobScheduler(
    "fanout-nightly",
    { pattern: "30 2 * * *", tz: "Asia/Kolkata" },
    { name: "fanout-nightly", data: {} },
  );
  await q.upsertJobScheduler("fanout-catalog-refresh", { every: 30 * 60_000 }, { name: "fanout-catalog-refresh", data: {} });
  await q.upsertJobScheduler(
    "fanout-catalog-map",
    { pattern: "45 2 * * *", tz: "Asia/Kolkata" },
    { name: "fanout-catalog-map", data: {} },
  );
  await q.upsertJobScheduler("fanout-rules", { every: 30 * 60_000 }, { name: "fanout-rules", data: {} });
  await q.upsertJobScheduler("reports-due", { every: 15 * 60_000 }, { name: "reports-due", data: {} });
  await q.upsertJobScheduler("refresh-tokens", { every: 10 * 60_000 }, { name: "refresh-tokens", data: {} });
}

/** Enqueue one run per ACTIVE connection, skipping those with an in-flight run of the same kind. */
export async function fanOut(kind: "INTRADAY" | "NIGHTLY"): Promise<number> {
  const conns = await db.connection.findMany({ where: { status: "ACTIVE" } });
  let n = 0;
  for (const c of conns) {
    if (isDemoConnection(c)) continue;
    if (await enqueueOne(c.id, c.orgId, c.platform, kind)) n++;
  }
  return n;
}

async function enqueueOne(
  connectionId: string,
  orgId: string,
  platform: "SHOPIFY" | "META" | "GOOGLE",
  kind: SyncKind,
  days?: number,
): Promise<boolean> {
  // Runs stuck for hours (crash/OOM) are failed so they cannot block fan-out forever.
  await db.syncRun.updateMany({
    where: { connectionId, kind, status: { in: ["QUEUED", "RUNNING", "RATE_LIMITED"] }, createdAt: { lt: new Date(Date.now() - 6 * 3600_000) } },
    data: { status: "FAILED", error: "Stale run reaped", finishedAt: new Date() },
  });
  const busy = await db.syncRun.findFirst({
    where: { connectionId, kind, status: { in: ["QUEUED", "RUNNING", "RATE_LIMITED"] } },
    select: { id: true },
  });
  if (busy) return false;
  const run = await db.syncRun.create({ data: { orgId, platform, connectionId, kind, status: "QUEUED" } });
  await enqueueSync(platform, { connectionId, orgId, kind, syncRunId: run.id, days });
  return true;
}

/** UI "Resync" button (via cron route / server action). */
export async function enqueueBackfillNow(connectionId: string, days?: number): Promise<boolean> {
  const c = await db.connection.findUnique({ where: { id: connectionId } });
  if (!c || isDemoConnection(c)) return false;
  return enqueueOne(c.id, c.orgId, c.platform, "BACKFILL", days);
}

export async function refreshTokens(): Promise<number> {
  const soon = new Date(Date.now() + 24 * 3600_000);
  const conns = await db.connection.findMany({
    where: { status: "ACTIVE", platform: { in: ["META", "GOOGLE"] }, expiresAt: { lte: soon } },
    select: { id: true, platform: true },
  });
  for (const c of conns) {
    try {
      await getValidAccessToken(c.id);
    } catch (e) {
      console.warn(`[refresh-tokens] ${c.platform} ${c.id} failed: ${(e as Error).message}`);
    }
  }
  return conns.length;
}

/** Safety net: refresh every org with an active auto-refresh set (the debounce hook may miss events). */
export async function fanOutCatalogRefresh(): Promise<number> {
  const rows = await db.productSet.findMany({
    where: { status: "ACTIVE", autoRefresh: true },
    select: { orgId: true },
    distinct: ["orgId"],
  });
  for (const r of rows) await enqueueCatalog({ kind: "refresh-org", orgId: r.orgId });
  return rows.length;
}

/** Nightly: re-map retailer ids for every catalog whose connection is ACTIVE. */
export async function fanOutCatalogMap(): Promise<number> {
  const cats = await db.catalog.findMany({ where: { connection: { status: "ACTIVE" } }, select: { id: true } });
  for (const c of cats) await enqueueCatalog({ kind: "map-items", catalogId: c.id });
  return cats.length;
}

export async function processScheduler(job: Job): Promise<unknown> {
  switch (job.name) {
    case "fanout-intraday":
      return { enqueued: await fanOut("INTRADAY") };
    case "fanout-nightly":
      return { enqueued: await fanOut("NIGHTLY") };
    case "fanout-catalog-refresh":
      return { enqueued: await fanOutCatalogRefresh() };
    case "fanout-catalog-map":
      return { enqueued: await fanOutCatalogMap() };
    case "fanout-rules":
      return { enqueued: await fanOutRules() };
    case "reports-due":
      await enqueueDueReports();
      return { enqueued: 1 };
    case "refresh-tokens":
      return { checked: await refreshTokens() };
    default:
      console.warn(`[scheduler] unknown job ${job.name}`);
      return null;
  }
}

/** One rules job per org that has at least one enabled rule. */
export async function fanOutRules(): Promise<number> {
  const rows = await db.automationRule.findMany({ where: { isEnabled: true }, select: { orgId: true }, distinct: ["orgId"] });
  for (const r of rows) await enqueueRules(r.orgId);
  return rows.length;
}
