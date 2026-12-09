import { loadOverrides } from "@/server/catalog-manager/overrides/store";
import { loadImageConfig } from "@/server/catalog-manager/configuration/load";
import { excludedProductIds } from "@/lib/catalog-manager/overrides/push-integration";

/** Product ids the store owner excluded from a platform's ads (org-scoped). */
export async function loadExcludedIds(orgId: string, productIds: string[], platform: "META" | "GOOGLE"): Promise<Set<string>> {
  if (!productIds.length) return new Set();
  return excludedProductIds(await loadOverrides(orgId, productIds), platform);
}

export { loadOverrides, loadImageConfig };
