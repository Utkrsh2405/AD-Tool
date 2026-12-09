import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import { HUB_KEY, parseHub, type HubConfig } from "@/lib/integrations-hub/catalog";

export async function getHub(orgId: string): Promise<HubConfig> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const raw = row?.config && typeof row.config === "object" && !Array.isArray(row.config) ? (row.config as Record<string, unknown>) : {};
  return parseHub(raw[HUB_KEY]);
}

/** Locked update of only our namespace; other modules' settings are preserved. */
export async function updateHub(orgId: string, fn: (h: HubConfig) => HubConfig): Promise<{ before: HubConfig; after: HubConfig }> {
  return mutateOrgConfig(orgId, (raw) => {
    const before = parseHub(raw[HUB_KEY]);
    const after = parseHub(fn(before));
    return { config: { ...raw, [HUB_KEY]: after }, result: { before, after } };
  });
}
