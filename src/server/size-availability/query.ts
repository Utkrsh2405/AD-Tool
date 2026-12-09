import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import { aggregateVariants, evaluateSizes, parseCoreSizes, DEFAULT_CORE_SIZES, type SizeVerdict } from "@/lib/size-availability/sizes";

export interface SizeRow extends SizeVerdict {
  id: string; title: string; imageUrl: string | null; spend7d: number; sizeList: string;
}

export async function getCoreSizes(orgId: string): Promise<string[]> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const c = row?.config as Record<string, unknown> | null;
  const s = (c?.sizeAvailability as { coreSizes?: unknown } | undefined)?.coreSizes;
  return Array.isArray(s) && s.length ? parseCoreSizes(s.map(String)) : [...DEFAULT_CORE_SIZES];
}

export async function saveCoreSizes(orgId: string, sizes: string[]): Promise<void> {
  await mutateOrgConfig(orgId, (raw) => ({ config: { ...raw, sizeAvailability: { coreSizes: sizes } }, result: undefined }));
}

/** Computes per-size stock from stored Shopify variants, refreshes the SizeAvailability cache, and flags advertised products. */
export async function loadSizeRows(orgId: string, core: string[]): Promise<{ rows: SizeRow[]; productsWithoutSizes: number }> {
  const products = await db.product.findMany({
    where: { store: { orgId }, status: "ACTIVE" },
    select: { id: true, title: true, imageUrl: true, variants: { select: { title: true, inventoryQty: true } } },
    take: 5000,
  });
  const since = new Date(Date.now() - 7 * 86400000);
  const spend = await db.productInsightDaily.groupBy({ by: ["productId"], where: { orgId, date: { gte: since }, productId: { not: null } }, _sum: { spend: true } });
  const spendBy = new Map(spend.map((s) => [s.productId as string, Number(s._sum.spend ?? 0)]));
  const rows: SizeRow[] = [];
  const cache: { orgId: string; productId: string; size: string; available: number; total: number }[] = [];
  let without = 0;
  for (const p of products) {
    const sizes = aggregateVariants(p.variants);
    if (!sizes.length) { without++; continue; }
    sizes.forEach((s) => cache.push({ orgId, productId: p.id, ...s }));
    const sp = spendBy.get(p.id) ?? 0;
    const v = evaluateSizes(sizes, core, sp > 0);
    rows.push({ ...v, id: p.id, title: p.title, imageUrl: p.imageUrl, spend7d: sp, sizeList: sizes.map((s) => `${s.size}${s.available > 0 ? "" : " (out)"}`).join(", ") });
  }
  if (cache.length) {
    await db.$transaction([
      db.sizeAvailability.deleteMany({ where: { orgId, productId: { in: rows.map((r) => r.id) } } }),
      db.sizeAvailability.createMany({ data: cache, skipDuplicates: true }),
    ]).catch((e) => console.error("[sizes] cache refresh failed", e instanceof Error ? e.message : e));
  }
  rows.sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.spend7d - a.spend7d);
  return { rows, productsWithoutSizes: without };
}
