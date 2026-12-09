import type { SyncProcessor } from "@/connectors/types";
import { AuthError } from "@/connectors/google/oauth";
import { dateRange, syncInsights, syncStructure } from "@/connectors/google/sync";
import { db } from "@/server/db";
import { skipIfDemoSync } from "@/server/demo/guard";
import { markConnection } from "@/server/connections/store";
import { finishSyncRun, markRateLimited, setProgress, startSyncRun } from "@/server/sync-run";
import { RateLimitError } from "@/lib/rate-limit";

export const processSync: SyncProcessor = async (job) => {
  const { connectionId, orgId, kind } = job.data;
  if (await skipIfDemoSync(connectionId, job.data.syncRunId)) return; // demo data is never re-fetched
  const runId =
    job.data.syncRunId ?? (await startSyncRun(orgId, "GOOGLE", connectionId, kind)).id;
  await db.syncRun.update({ where: { id: runId }, data: { status: "RUNNING", startedAt: new Date(), error: null } });

  try {
    const org = await db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } });
    // Google can restate conversions for ~3 days, so INTRADAY re-reads 2 full days.
    const days = kind === "BACKFILL" ? job.data.days ?? 90 : kind === "NIGHTLY" ? 30 : 2;
    const { since, until } = dateRange(days, org.timezone);
    const withProducts = kind === "NIGHTLY" || kind === "BACKFILL";

    const accounts = await db.adAccount.findMany({
      where: { connectionId, platform: "GOOGLE", isEnabled: true, isMcc: false },
    });
    let done = 0;
    for (const a of accounts) {
      const structure = await syncStructure(a);
      await setProgress(runId, ((done + 0.5) / Math.max(1, accounts.length)) * 100, structure);
      const rows = await syncInsights(a, since, until, { products: withProducts });
      done++;
      await setProgress(runId, (done / Math.max(1, accounts.length)) * 100, rows);
    }
    await finishSyncRun(runId, true, undefined, { since, until, syncedAt: new Date().toISOString() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof RateLimitError) {
      await markRateLimited(runId, msg);
      throw e;
    }
    if (e instanceof AuthError) {
      await markConnection(connectionId, "NEEDS_REAUTH", msg);
      await finishSyncRun(runId, false, msg);
      return; // do not retry: user must reconnect
    }
    await finishSyncRun(runId, false, msg);
    throw e;
  }
};
