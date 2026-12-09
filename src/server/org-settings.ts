import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { applyPatch, parseStored, type OrgSettingsData, type OrgSettingsPatch } from "@/lib/org-settings/schema";

export type { OrgSettingsData, OrgSettingsPatch } from "@/lib/org-settings/schema";

export async function getOrgSettings(orgId: string): Promise<OrgSettingsData> {
  const row = await db.orgSettings.findUnique({ where: { orgId } });
  return parseStored(row?.config);
}

/**
 * Locked read-modify-write of the whole config JSON. Concurrent writers (org settings, campaignManager, automation)
 * queue on a row lock, so none overwrites another's namespace with a stale copy.
 */
export async function mutateOrgConfig<T>(orgId: string, fn: (raw: Record<string, unknown>) => { config: Record<string, unknown>; result: T }): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.orgSettings.upsert({ where: { orgId }, create: { orgId, config: {} }, update: {} });
    await tx.$queryRaw`SELECT 1 FROM "OrgSettings" WHERE "orgId" = ${orgId} FOR UPDATE`;
    const row = await tx.orgSettings.findUnique({ where: { orgId } });
    const raw = row?.config && typeof row.config === "object" && !Array.isArray(row.config) ? (row.config as Record<string, unknown>) : {};
    const { config, result } = fn(raw);
    await tx.orgSettings.update({ where: { orgId }, data: { config: config as Prisma.InputJsonValue } });
    return result;
  });
}

/** Deep-merge update. Throws a ZodError if the result is invalid. Keeps namespaces owned by other modules. */
export async function updateOrgSettings(orgId: string, patch: OrgSettingsPatch): Promise<OrgSettingsData> {
  return mutateOrgConfig(orgId, (raw) => {
    const next = applyPatch(parseStored(raw), patch);
    return { config: { ...raw, ...next }, result: next };
  });
}
