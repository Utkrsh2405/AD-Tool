import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";

const REASONS = [
  [{ message: "Image is too small. Use a picture of at least 500 x 500 pixels." }],
  [{ message: "Price on your website does not match the price in the feed." }],
  [{ message: "Missing product category. Add a Google product category." }],
  [{ message: "Product page could not be opened (404)." }, { message: "Availability does not match your website." }],
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Demo orgs only. Gives catalog items a platform status (about 10% rejected, a few pending, the rest approved).
 * Additive and idempotent: only rows that have no status yet are touched, and the pick is deterministic per row.
 */
export async function ensureDemoCatalogStatuses(orgId: string): Promise<number> {
  if (!(await orgHasDemoData(orgId))) return 0;
  const rows = await db.catalogItemMap.findMany({
    where: { platformStatus: null, catalog: { connection: { orgId } } },
    select: { id: true },
    take: 20000,
  });
  if (!rows.length) return 0;
  const now = new Date();
  const buckets: Record<string, string[]> = { APPROVED: [], PENDING: [] };
  const rejected: { id: string; reasons: number }[] = [];
  for (const r of rows) {
    const h = hash(r.id) % 100;
    if (h < 10) rejected.push({ id: r.id, reasons: hash(r.id + "r") % REASONS.length });
    else if (h < 13) buckets.PENDING.push(r.id);
    else buckets.APPROVED.push(r.id);
  }
  for (const [status, ids] of Object.entries(buckets)) {
    for (let i = 0; i < ids.length; i += 1000) {
      await db.catalogItemMap.updateMany({ where: { id: { in: ids.slice(i, i + 1000) }, platformStatus: null }, data: { platformStatus: status, statusSyncedAt: now } });
    }
  }
  for (let k = 0; k < REASONS.length; k++) {
    const ids = rejected.filter((r) => r.reasons === k).map((r) => r.id);
    for (let i = 0; i < ids.length; i += 1000) {
      await db.catalogItemMap.updateMany({ where: { id: { in: ids.slice(i, i + 1000) }, platformStatus: null }, data: { platformStatus: "REJECTED", rejectionReasons: REASONS[k], statusSyncedAt: now } });
    }
  }
  return rows.length;
}
