/** Ad text rotations (AdTextRotation records), kept in the org config JSON under "adText" via the row-locked mutateOrgConfig. */
import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import type { RotationDef } from "@/lib/ad-text/core";

export interface StoredRotation extends RotationDef { id: string; updatedAt: string; updatedBy: string | null }
export const MAX_ROTATIONS = 200;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const idOf = (platform: string, extId: string) => `${platform}:${extId}`;

function read(raw: unknown): Record<string, StoredRotation> {
  const a = isObj(raw) && isObj(raw.adText) && isObj(raw.adText.rotations) ? raw.adText.rotations : {};
  return a as Record<string, StoredRotation>;
}

export async function listRotations(orgId: string): Promise<StoredRotation[]> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  return Object.values(read(row?.config)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveRotation(orgId: string, userId: string, def: RotationDef): Promise<{ ok: true; rotation: StoredRotation } | { ok: false; error: string }> {
  const id = idOf(def.platform, def.campaignExtId);
  return mutateOrgConfig<{ ok: true; rotation: StoredRotation } | { ok: false; error: string }>(orgId, (raw) => {
    const all = read(raw);
    if (!all[id] && Object.keys(all).length >= MAX_ROTATIONS) return { config: raw, result: { ok: false as const, error: `You can keep up to ${MAX_ROTATIONS} rotations. Delete one first.` } };
    const rotation: StoredRotation = { ...def, id, updatedAt: new Date().toISOString(), updatedBy: userId };
    const adText = isObj(raw.adText) ? raw.adText : {};
    return { config: { ...raw, adText: { ...adText, rotations: { ...all, [id]: rotation } } }, result: { ok: true as const, rotation } };
  });
}

export async function deleteRotation(orgId: string, id: string): Promise<boolean> {
  return mutateOrgConfig(orgId, (raw) => {
    const all = read(raw);
    if (!all[id]) return { config: raw, result: false };
    const { [id]: _gone, ...rest } = all;
    void _gone;
    const adText = isObj(raw.adText) ? raw.adText : {};
    return { config: { ...raw, adText: { ...adText, rotations: rest } }, result: true };
  });
}

export async function listCampaigns(orgId: string): Promise<{ platform: "META" | "GOOGLE"; externalId: string; name: string }[]> {
  const rows = await db.campaign.findMany({
    where: { adAccount: { orgId } }, select: { platform: true, externalId: true, name: true },
    orderBy: { name: "asc" }, take: 500,
  });
  return rows.filter((r) => r.platform === "META" || r.platform === "GOOGLE").map((r) => ({ platform: r.platform as "META" | "GOOGLE", externalId: r.externalId, name: r.name }));
}
