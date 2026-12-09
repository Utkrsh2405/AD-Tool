import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import { parseCmConfig, type CampaignManagerConfig } from "@/lib/campaign-manager/config";

/**
 * Campaign Manager settings live in OrgSettings.config under the key "campaignManager".
 * We read/write the raw JSON so other keys are preserved. NOTE for the org-settings owner: the shared
 * orgSettingsSchema strips unknown keys, so updateOrgSettings() would drop this namespace unless the
 * schema uses .passthrough() (or declares campaignManager: z.record(z.unknown()).optional()).
 */
export async function getCmConfig(orgId: string): Promise<CampaignManagerConfig> {
  const row = await db.orgSettings.findUnique({ where: { orgId } });
  const raw = (row?.config ?? {}) as Record<string, unknown>;
  return parseCmConfig(raw.campaignManager);
}

/** Callers validate input first. Locked read-modify-write; other namespaces are preserved. */
export async function saveCmConfig(orgId: string, patch: Partial<CampaignManagerConfig>): Promise<{ before: CampaignManagerConfig; after: CampaignManagerConfig }> {
  return mutateOrgConfig(orgId, (raw) => {
    const before = parseCmConfig(raw.campaignManager);
    const after = parseCmConfig({ ...before, ...patch });
    return { config: { ...raw, campaignManager: after }, result: { before, after } };
  });
}
