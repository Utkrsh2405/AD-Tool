import type { Job } from "bullmq";
import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import type { CatalogJobPayload } from "@/server/queues";
import { evaluateAllSets, evaluateSet } from "@/server/productsets/members";
import { pushSet } from "@/server/productsets/push";
import { syncCatalogItemMap as mapMeta } from "@/connectors/meta/catalog";
import { syncCatalogItemMap as mapGoogle } from "@/connectors/google/merchant";
import { RateLimitError } from "@/lib/rate-limit";

export async function processCatalogJob(job: Job<CatalogJobPayload>): Promise<unknown> {
  const p = job.data;
  switch (p.kind) {
    case "refresh-org": {
      const { changedSetIds } = await evaluateAllSets(p.orgId, { onlyAutoRefresh: true });
      // Also retry sets whose last push failed, even if membership did not change.
      const failed = await db.productSetSync.findMany({
        where: {
          lastStatus: { in: ["FAILED", "RATE_LIMITED"] },
          productSet: { orgId: p.orgId, status: "ACTIVE", autoRefresh: true },
        },
        select: { productSetId: true },
      });
      const ids = [...new Set([...changedSetIds, ...failed.map((f) => f.productSetId)])];
      let limited = false;
      for (const id of ids) {
        const res = await pushSet(id);
        if (res.some((r) => r.status === "RATE_LIMITED")) limited = true;
      }
      // Re-run later; sets already pushed are skipped by memberHash.
      if (limited) throw new RateLimitError(60_000, "Rate limited while pushing product sets");
      return { pushed: ids.length };
    }
    case "push-set": {
      const set = await db.productSet.findUnique({ where: { id: p.setId }, select: { id: true } });
      if (!set) return null;
      await evaluateSet(p.setId);
      const res = await pushSet(p.setId, { force: p.force });
      if (res.some((r) => r.status === "RATE_LIMITED")) throw new RateLimitError(60_000, "Rate limited");
      return res;
    }
    case "map-items": {
      const cat = await db.catalog.findUnique({ where: { id: p.catalogId }, select: { platform: true, connection: { select: { config: true } } } });
      if (!cat || isDemoConnection(cat.connection)) return null;
      if (cat.platform === "META") return mapMeta(p.catalogId);
      if (cat.platform === "GOOGLE") return mapGoogle(p.catalogId);
      return null;
    }
  }
}
