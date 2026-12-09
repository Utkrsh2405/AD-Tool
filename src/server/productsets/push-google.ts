import { db } from "@/server/db";
import { hashIds } from "@/lib/productsets/hash";
import {
  decodeState,
  deleteLabels,
  encodeState,
  ensureSupplementalDataSource,
  insertLabels,
  MerchantApiError,
  readConfig,
  syncCatalogItemMap,
  type OfferState,
} from "@/connectors/google/merchant";
import { loadExcludedIds } from "./push-overrides";

const SLOT_RE = /^custom_label_[0-4]$/;
const CONCURRENCY = 5;

export interface LabelSet {
  id: string;
  priority: number;
  slot: string;
  value: string;
  productIds: Set<string>;
}

/** Pure. Lower priority number wins when sets overlap on the same slot for a product. */
export function computeLabelAssignments(sets: LabelSet[]): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  const ordered = [...sets].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  for (const s of ordered) {
    for (const pid of s.productIds) {
      const rec = out.get(pid) ?? {};
      if (!(s.slot in rec)) rec[s.slot] = s.value;
      out.set(pid, rec);
    }
  }
  return out;
}

const sameLabels = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

async function loadLabelSets(catalogId: string, excludeSyncId?: string): Promise<LabelSet[]> {
  const syncs = await db.productSetSync.findMany({
    where: {
      catalogId,
      googleCustomLabel: { not: null },
      googleLabelValue: { not: null },
      productSet: { status: { in: ["ACTIVE", "PAUSED"] } }, // paused sets keep their labels
      ...(excludeSyncId ? { id: { not: excludeSyncId } } : {}),
    },
    include: { productSet: { include: { members: { select: { productId: true } } } } },
  });
  const all = syncs.flatMap((s) => s.productSet.members.map((m) => m.productId));
  const excluded = syncs.length ? await loadExcludedIds(syncs[0].productSet.orgId, [...new Set(all)], "GOOGLE") : new Set<string>();
  return syncs
    .filter((s) => SLOT_RE.test(s.googleCustomLabel ?? ""))
    .map((s) => ({
      id: s.productSetId,
      priority: s.productSet.priority,
      slot: s.googleCustomLabel as string,
      value: s.googleLabelValue as string,
      // "Exclude from ads" overrides drop products from the set; the stop-loss set keeps its members.
      productIds: new Set(s.productSet.members.map((m) => m.productId).filter((id) => s.productSet.isSystemStoploss || !excluded.has(id))),
    }));
}

/** Stops all workers after the first failure so nothing keeps calling Google after the job has failed. */
async function pool<T>(items: T[], fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && i < items.length) {
      try {
        await fn(items[i++]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

/** Serialises reconciles per catalog (single worker process) so snapshots are never stale. */
const locks = new Map<string, Promise<unknown>>();
function withCatalogLock<T>(catalogId: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(catalogId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(catalogId, tail);
  void tail.then(() => {
    if (locks.get(catalogId) === tail) locks.delete(catalogId);
  });
  return run;
}

/** Make Merchant Center match the desired labels for every mapped offer. Per-offer state is saved after each call, so retries resume. */
async function reconcile(catalogId: string, sets: LabelSet[]): Promise<{ pushed: number; removed: number }> {
  const cat = await db.catalog.findUniqueOrThrow({ where: { id: catalogId } });
  if (cat.platform !== "GOOGLE") throw new MerchantApiError(400, "That catalog is not a Google Merchant Center account.");
  if (!(await db.catalogItemMap.count({ where: { catalogId } }))) await syncCatalogItemMap(catalogId);
  const dataSource = await ensureSupplementalDataSource(catalogId);
  const cfg = readConfig(cat.config);
  const assignments = computeLabelAssignments(sets);
  const items = await db.catalogItemMap.findMany({ where: { catalogId, productId: { not: null } } });

  type Job = { id: string; offerId: string; state: OfferState; remove: boolean };
  const jobs: Job[] = [];
  for (const it of items) {
    const cur = decodeState(it.externalItemId) ?? { l: cfg.languageCode ?? "en", f: cfg.feedLabel ?? "IN", labels: {} };
    const want = assignments.get(it.productId as string) ?? {};
    if (sameLabels(cur.labels, want)) continue;
    jobs.push({ id: it.id, offerId: it.retailerId, state: { ...cur, labels: want }, remove: Object.keys(want).length === 0 });
  }
  let pushed = 0;
  let removed = 0;
  await pool(jobs, async (j) => {
    const prev = items.find((i) => i.id === j.id);
    const cur = decodeState(prev?.externalItemId) ?? j.state;
    if (j.remove) {
      await deleteLabels(cat.connectionId, cat.externalId, dataSource, j.offerId, cur);
      removed++;
    } else {
      await insertLabels(cat.connectionId, cat.externalId, dataSource, j.offerId, j.state);
      pushed++;
    }
    await db.catalogItemMap.update({ where: { id: j.id }, data: { externalItemId: encodeState(j.state) } });
  });
  return { pushed, removed };
}

export async function pushSetToGoogle(syncId: string): Promise<{ pushed: number; removed: number; skipped: boolean; unmatched: number }> {
  const sync = await db.productSetSync.findUniqueOrThrow({
    where: { id: syncId },
    include: { productSet: { include: { members: { select: { productId: true } } } }, catalog: true },
  });
  if (sync.catalog.platform !== "GOOGLE") throw new MerchantApiError(400, "This target is not a Google Merchant Center account.");
  const slot = sync.googleCustomLabel;
  const value = sync.googleLabelValue;
  if (!slot || !SLOT_RE.test(slot) || !value) throw new MerchantApiError(400, "Pick a label slot (custom_label_0 to 4) and a label name for Google first.");

  const excluded = sync.productSet.isSystemStoploss ? new Set<string>() : await loadExcludedIds(sync.productSet.orgId, sync.productSet.members.map((m) => m.productId), "GOOGLE");
  const ids = sync.productSet.members.map((m) => m.productId).filter((id) => !excluded.has(id));
  const hash = hashIds([...ids, `#${slot}=${value}`]);
  if (sync.memberHash === hash && sync.lastStatus === "SUCCESS") return { pushed: 0, removed: 0, skipped: true, unmatched: 0 };

  const { pushed, removed } = await withCatalogLock(sync.catalogId, async () => {
    const sets = await loadLabelSets(sync.catalogId); // re-read inside the lock
    if (!sets.some((s) => s.id === sync.productSetId)) {
      sets.push({ id: sync.productSetId, priority: sync.productSet.priority, slot, value, productIds: new Set(ids) });
    }
    return reconcile(sync.catalogId, sets);
  });

  const mapped = await db.catalogItemMap.findMany({ where: { catalogId: sync.catalogId, productId: { in: ids } }, select: { productId: true } });
  const have = new Set(mapped.map((m) => m.productId));
  const unmatched = ids.filter((id) => !have.has(id)).length;

  await db.productSetSync.update({
    where: { id: syncId },
    data: { memberHash: hash, lastPushedAt: new Date(), lastStatus: "SUCCESS", lastError: null, pushedCount: ids.length - unmatched },
  });
  return { pushed, removed, skipped: false, unmatched };
}

/** Removes this set's labels (other sets keep theirs; overlapped products fall back to the next-priority set). */
export async function deleteGoogleSet(syncId: string): Promise<void> {
  const sync = await db.productSetSync.findUniqueOrThrow({ where: { id: syncId } });
  if (sync.catalogId && (await db.catalogItemMap.count({ where: { catalogId: sync.catalogId } })) === 0) return; // nothing was ever pushed
  await withCatalogLock(sync.catalogId, async () => reconcile(sync.catalogId, await loadLabelSets(sync.catalogId, syncId)));
}
