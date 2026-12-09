import { db } from "@/server/db";

/**
 * Thin adapter over the ProductOverride model. The products builder is creating the shared override API in
 * src/server/catalog-manager/overrides; until that exists this writes the same row shape directly
 * (field "TITLE", source "AI_TITLE"). Overrides are applied at push time and never written back to Shopify.
 */
export const TITLE_FIELD = "TITLE";
export const AI_TITLE_SOURCE = "AI_TITLE";

export async function applyTitleOverrides(orgId: string, userId: string, rows: { productId: string; title: string }[]): Promise<number> {
  if (!rows.length) return 0;
  await db.$transaction(
    rows.map((r) =>
      db.productOverride.upsert({
        where: { orgId_productId_field: { orgId, productId: r.productId, field: TITLE_FIELD } },
        create: { orgId, productId: r.productId, field: TITLE_FIELD, value: r.title, source: AI_TITLE_SOURCE, createdByUserId: userId },
        update: { value: r.title, source: AI_TITLE_SOURCE, createdByUserId: userId },
      }),
    ),
  );
  return rows.length;
}

/** Product ids that currently carry an AI title override. */
export async function aiTitledProductIds(orgId: string): Promise<Set<string>> {
  const rows = await db.productOverride.findMany({ where: { orgId, field: TITLE_FIELD, source: AI_TITLE_SOURCE }, select: { productId: true } });
  return new Set(rows.map((r) => r.productId));
}
