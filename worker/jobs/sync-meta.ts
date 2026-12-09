import { UnrecoverableError } from "bullmq";
import type { AdAccount } from "@prisma/client";
import type { SyncProcessor } from "@/connectors/types";
import { db } from "@/server/db";
import { skipIfDemoSync } from "@/server/demo/guard";
import { markConnection } from "@/server/connections/store";
import { finishSyncRun, markRateLimited, setProgress, startSyncRun } from "@/server/sync-run";
import { RateLimitError } from "@/lib/rate-limit";
import { AuthError } from "@/connectors/meta/client";
import { syncInsights, syncStructure } from "@/connectors/meta/sync";

const STRUCTURE_STALE_MS = 6 * 3600_000;

/** Calendar day (YYYY-MM-DD) of `d` in an IANA timezone. */
const dayIn = (tz: string, d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

async function lastStructureAt(connectionId: string): Promise<number> {
  const runs = await db.syncRun.findMany({
    where: { connectionId, platform: "META", status: "SUCCESS" },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { cursor: true },
  });
  for (const r of runs) {
    const at = (r.cursor as { structureAt?: string } | null)?.structureAt;
    if (at) return Date.parse(at);
  }
  return 0;
}

export const processSync: SyncProcessor = async (job) => {
  const { connectionId, orgId, kind } = job.data;
  if (await skipIfDemoSync(connectionId, job.data.syncRunId)) return; // demo data is never re-fetched
  const runId = job.data.syncRunId ?? (await startSyncRun(orgId, "META", connectionId, kind)).id;
  if (job.data.syncRunId) await db.syncRun.update({ where: { id: runId }, data: { status: "RUNNING", startedAt: new Date(), error: null } });

  try {
    const [org, accounts, lastStructure] = await Promise.all([
      db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } }),
      db.adAccount.findMany({ where: { connectionId, platform: "META", isEnabled: true } }),
      lastStructureAt(connectionId),
    ]);

    const days = kind === "BACKFILL" ? (job.data.days ?? 90) : kind === "NIGHTLY" ? 30 : 2;
    const doStructure = kind !== "INTRADAY" || Date.now() - lastStructure > STRUCTURE_STALE_MS;

    let structureAt = lastStructure ? new Date(lastStructure).toISOString() : undefined;
    const run = async (a: AdAccount, idx: number) => {
      const slice = 100 / Math.max(1, accounts.length);
      const base = idx * slice;
      if (doStructure) {
        await setProgress(runId, base + slice * 0.1, await syncStructure(a));
        structureAt = new Date().toISOString();
      }
      const tz = a.timezone ?? org.timezone;
      // Meta restates attribution for ~7 days; ranges end "today" in the account timezone.
      await syncInsights(a, dayIn(tz, daysAgo(days - 1)), dayIn(tz, new Date()), (frac, n) =>
        setProgress(runId, base + slice * (0.1 + 0.9 * frac), n),
      );
    };
    for (const [i, a] of accounts.entries()) await run(a, i);

    await finishSyncRun(runId, true, undefined, { structureAt, syncedAt: new Date().toISOString(), days });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof RateLimitError) {
      await markRateLimited(runId, msg);
      throw e; // worker delays the job by retryAfterMs
    }
    await finishSyncRun(runId, false, msg);
    if (e instanceof AuthError) {
      await markConnection(connectionId, "NEEDS_REAUTH", msg);
      throw new UnrecoverableError(msg);
    }
    throw e;
  }
};
