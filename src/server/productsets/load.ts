import { db } from "@/server/db";
import { SET_TEMPLATES } from "@/server/productsets/templates";
import type { CatalogOption, Suggestions, TemplateOption } from "@/components/catalog/types";

const CAP = 500;
const uniq = (xs: Iterable<string | null | undefined>) =>
  [...new Set([...xs].map((x) => (x ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, CAP);

/** Distinct tags / product types / vendors / collections for autocomplete. Always org-scoped. */
export async function loadSuggestions(orgId: string): Promise<Suggestions> {
  const [products, collections] = await Promise.all([
    db.product.findMany({ where: { store: { orgId } }, select: { tags: true, productType: true, vendor: true }, take: 5000 }),
    db.collection.findMany({ where: { store: { orgId } }, select: { title: true }, take: CAP }),
  ]);
  return {
    tags: uniq(products.flatMap((p) => p.tags)),
    productTypes: uniq(products.map((p) => p.productType)),
    vendors: uniq(products.map((p) => p.vendor)),
    collections: uniq(collections.map((c) => c.title)),
  };
}

export async function loadCatalogOptions(orgId: string, excludeSetId?: string): Promise<CatalogOption[]> {
  const cats = await db.catalog.findMany({
    where: { connection: { orgId, status: { in: ["ACTIVE", "NEEDS_REAUTH"] } }, platform: { in: ["META", "GOOGLE"] } },
    select: { id: true, platform: true, name: true, syncs: { where: { googleCustomLabel: { not: null }, ...(excludeSetId ? { productSetId: { not: excludeSetId } } : {}) }, select: { googleCustomLabel: true } } },
    orderBy: [{ platform: "asc" }, { name: "asc" }],
  });
  return cats.map((c) => ({
    id: c.id,
    platform: c.platform as "META" | "GOOGLE",
    name: c.name,
    usedSlots: [...new Set(c.syncs.map((s) => s.googleCustomLabel ?? ""))].filter(Boolean),
  }));
}

export function templateOptions(): TemplateOption[] {
  return SET_TEMPLATES.map((t) => ({ key: t.key, name: t.name, description: t.description, tree: t.tree, suggestedGoogleLabel: t.suggestedGoogleLabel }));
}
