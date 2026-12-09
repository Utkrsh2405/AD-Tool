import { db } from "@/server/db";
import { parseImageConfig, type ImageConfig } from "@/lib/catalog-manager/overrides/image-config";

export function isObj(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }

/** Stored at OrgSettings.config.catalog.image. Applied when feeds and pushes are built, never to Shopify. */
export async function loadImageConfig(orgId: string): Promise<ImageConfig> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const cat = isObj(row?.config) ? (row!.config as Record<string, unknown>).catalog : null;
  return parseImageConfig(isObj(cat) ? cat.image : null);
}

/** A product image from this org to preview with. */
export async function sampleProductImage(orgId: string): Promise<{ url: string; title: string } | null> {
  const p = await db.product.findFirst({ where: { store: { orgId }, status: "ACTIVE", imageUrl: { not: null } }, orderBy: { units30d: "desc" }, select: { imageUrl: true, title: true } });
  return p?.imageUrl ? { url: p.imageUrl, title: p.title } : null;
}
