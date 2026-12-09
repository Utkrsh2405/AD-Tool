import { db } from "@/server/db";
import type { OverrideRow } from "@/lib/catalog-manager/overrides/apply";

/** Overrides for the given products, ready for applyOverrides(). Org-scoped. Used by the push code. */
export async function loadOverrides(orgId: string, productIds: string[]): Promise<Map<string, OverrideRow[]>> {
  const out = new Map<string, OverrideRow[]>();
  for (let i = 0; i < productIds.length; i += 2000) {
    const rows = await db.productOverride.findMany({
      where: { orgId, productId: { in: productIds.slice(i, i + 2000) } },
      select: { productId: true, field: true, value: true },
    });
    for (const r of rows) {
      const a = out.get(r.productId) ?? [];
      a.push({ field: r.field, value: r.value });
      out.set(r.productId, a);
    }
  }
  return out;
}
