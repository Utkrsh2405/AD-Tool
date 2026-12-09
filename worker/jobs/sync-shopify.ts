import type { SyncProcessor } from "@/connectors/types";
import { db } from "@/server/db";
import { skipIfDemoSync } from "@/server/demo/guard";
import { scheduleSetRefresh } from "@/server/productsets/refresh";
import { RateLimitError } from "@/lib/rate-limit";
import { finishSyncRun, markRateLimited, setProgress, startSyncRun } from "@/server/sync-run";
import { discover } from "@/connectors/shopify/discover";
import { ShopifyAuthError } from "@/connectors/shopify/client";
import { getStore, recomputeVelocity, syncCatalog, syncOrders } from "@/connectors/shopify/sync";

const DAY = 86_400_000;

export const processSync: SyncProcessor = async (job) => {
  const { connectionId, orgId, kind } = job.data;
  if (await skipIfDemoSync(connectionId, job.data.syncRunId)) return; // demo data is never re-fetched
  const conn = await db.connection.findUnique({ where: { id: connectionId } });
  if (!conn || conn.status === "REVOKED" || !conn.externalId) {
    if (job.data.syncRunId)
      await db.syncRun.updateMany({
        where: { id: job.data.syncRunId, status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "FAILED", error: "Connection unavailable", finishedAt: new Date() },
      });
    return;
  }

  let runId = job.data.syncRunId;
  if (runId) {
    // Continuing (or retrying) a pre-created run.
    await db.syncRun.update({ where: { id: runId }, data: { status: "RUNNING", startedAt: new Date(), error: null } });
  } else {
    runId = (await startSyncRun(orgId, "SHOPIFY", connectionId, kind)).id;
  }

  try {
    let store = await db.store.findFirst({ where: { connectionId } });
    if (!store) {
      await discover(connectionId);
      store = await getStore(connectionId);
    }
    const startedAt = Date.now();
    let rows = 0;

    if (kind === "BACKFILL") {
      rows += await syncCatalog(conn, { syncRunId: runId, progress: [0, 30] });
      const days = job.data.days ?? 90;
      rows += (await syncOrders(conn, { from: new Date(startedAt - days * DAY), syncRunId: runId, progress: [30, 90] })).rows;
      await setProgress(runId, 95);
      await recomputeVelocity(store.id);
    } else if (kind === "NIGHTLY") {
      rows += (await syncOrders(conn, { from: new Date(startedAt - 30 * DAY), syncRunId: runId, progress: [0, 60] })).rows;
      rows += await syncCatalog(conn, { syncRunId: runId, progress: [60, 90] });
      await setProgress(runId, 95);
      await recomputeVelocity(store.id);
    } else {
      // INTRADAY: orders updated since the watermark (5 min overlap), plus products changed since then
      // so inventory deltas land even if a webhook was missed.
      const fresh = await db.store.findUniqueOrThrow({ where: { id: store.id } });
      const since = fresh.lastOrderSyncAt ? new Date(fresh.lastOrderSyncAt.getTime() - 5 * 60_000) : new Date(startedAt - 2 * DAY);
      rows += (await syncOrders(conn, { from: since, syncRunId: runId, progress: [0, 70] })).rows;
      rows += await syncCatalog(conn, { since, syncRunId: runId, progress: [70, 95] });
    }
    try {
      await scheduleSetRefresh(orgId); // debounced; must never fail the sync
    } catch (e) {
      console.warn(`[sync-shopify] scheduleSetRefresh failed: ${(e as Error).message}`);
    }
    await finishSyncRun(runId, true, undefined, { ordersUpdatedThrough: new Date(startedAt - 2 * 60_000).toISOString(), rows });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof RateLimitError) {
      await markRateLimited(runId, msg);
      throw e; // worker delays the job by retryAfterMs
    }
    await finishSyncRun(runId, false, msg);
    if (e instanceof ShopifyAuthError) return; // connection already NEEDS_REAUTH; retrying cannot help
    throw e;
  }
};
