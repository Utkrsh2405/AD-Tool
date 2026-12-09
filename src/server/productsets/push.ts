import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import { simulatePush } from "@/server/demo/simulate";
import { RateLimitError } from "@/lib/rate-limit";
import { deleteMetaSet, pushSetToMeta } from "@/server/productsets/push-meta";
import { deleteGoogleSet, pushSetToGoogle } from "@/server/productsets/push-google";

export interface PushResult {
  platform: "META" | "GOOGLE";
  status: "SUCCESS" | "FAILED" | "SKIPPED" | "RATE_LIMITED";
  error?: string;
  pushed?: number;
}

/** Push one set to every connected catalog. One platform failing never blocks or throws for the other. */
export async function pushSet(setId: string, opts?: { force?: boolean }): Promise<PushResult[]> {
  const set = await db.productSet.findUnique({
    where: { id: setId },
    include: { syncs: { include: { catalog: { include: { connection: { select: { config: true } } } } } } },
  });
  if (!set || set.purpose !== "SET" || set.status === "PAUSED") return []; // paused: leave platform state untouched
  const out: PushResult[] = [];
  for (const sync of set.syncs) {
    const platform = sync.catalog.platform;
    if (platform !== "META" && platform !== "GOOGLE") continue;
    if (isDemoConnection(sync.catalog.connection)) {
      out.push({ platform, status: "SUCCESS", pushed: await simulatePush(sync.id) }); // demo: mark pushed locally
      continue;
    }
    try {
      // A non-SUCCESS lastStatus makes the pushers ignore the memberHash skip.
      if (opts?.force) await db.productSetSync.update({ where: { id: sync.id }, data: { lastStatus: "QUEUED" } });
      const r = platform === "META" ? await pushSetToMeta(sync.id) : await pushSetToGoogle(sync.id);
      out.push({ platform, status: r.skipped ? "SKIPPED" : "SUCCESS", pushed: r.pushed });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const limited = e instanceof RateLimitError;
      await db.productSetSync
        .update({
          where: { id: sync.id },
          data: { lastStatus: limited ? "RATE_LIMITED" : "FAILED", lastError: msg.slice(0, 1000) },
        })
        .catch(() => undefined);
      out.push({ platform, status: limited ? "RATE_LIMITED" : "FAILED", error: msg });
    }
  }
  return out;
}

/** Remove a set from every platform (best effort; call before deleting the DB row). */
export async function deleteSetEverywhere(setId: string): Promise<void> {
  const syncs = await db.productSetSync.findMany({ where: { productSetId: setId }, include: { catalog: true } });
  for (const s of syncs) {
    try {
      if (s.catalog.platform === "META") await deleteMetaSet(s.id);
      else if (s.catalog.platform === "GOOGLE") await deleteGoogleSet(s.id);
    } catch (e) {
      console.warn(`[productsets] delete on ${s.catalog.platform} failed: ${(e as Error).message}`);
    }
  }
}
