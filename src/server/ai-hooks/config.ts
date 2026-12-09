import { z } from "zod";
import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";

/**
 * Lives in OrgSettings.config.creative (a namespace this module shares with other creative features: always spread the
 * existing object when writing). Other namespaces are preserved by mutateOrgConfig.
 */
export const taggingStateSchema = z.object({
  status: z.enum(["IDLE", "QUEUED", "RUNNING", "DONE", "STOPPED"]).default("IDLE"),
  total: z.number().int().min(0).default(0),
  done: z.number().int().min(0).default(0),
  failed: z.number().int().min(0).default(0),
  skipped: z.number().int().min(0).default(0),
  costInr: z.number().min(0).default(0),
  startedAt: z.string().nullable().default(null),
  finishedAt: z.string().nullable().default(null),
  message: z.string().max(300).nullable().default(null),
});
export type TaggingState = z.infer<typeof taggingStateSchema>;

export interface AiHooksConfig {
  enabled: boolean;
  enabledAt: string | null;
  tagging: TaggingState;
}

function creativeNs(raw: unknown): Record<string, unknown> {
  const c = (raw as Record<string, unknown> | null | undefined)?.creative;
  return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : {};
}

export function parseAiHooksConfig(rawConfig: unknown): AiHooksConfig {
  const ns = creativeNs(rawConfig);
  const t = taggingStateSchema.safeParse(ns.aiHooksTagging ?? {});
  return {
    enabled: ns.aiHooksEnabled === true,
    enabledAt: typeof ns.aiHooksEnabledAt === "string" ? ns.aiHooksEnabledAt : null,
    tagging: t.success ? t.data : taggingStateSchema.parse({}),
  };
}

export async function getAiHooksConfig(orgId: string): Promise<AiHooksConfig> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  return parseAiHooksConfig(row?.config);
}

export async function setAiHooksEnabled(orgId: string, enabled: boolean): Promise<{ before: boolean; after: boolean }> {
  return mutateOrgConfig(orgId, (raw) => {
    const ns = creativeNs(raw);
    const before = ns.aiHooksEnabled === true;
    const next = { ...ns, aiHooksEnabled: enabled, aiHooksEnabledAt: enabled ? new Date().toISOString() : ns.aiHooksEnabledAt ?? null };
    return { config: { ...raw, creative: next }, result: { before, after: enabled } };
  });
}

export async function saveTaggingState(orgId: string, patch: Partial<TaggingState>): Promise<TaggingState> {
  return mutateOrgConfig(orgId, (raw) => {
    const ns = creativeNs(raw);
    const cur = parseAiHooksConfig(raw).tagging;
    const next = taggingStateSchema.parse({ ...cur, ...patch });
    return { config: { ...raw, creative: { ...ns, aiHooksTagging: next } }, result: next };
  });
}

/** Stale-run window: a run that never reported back is treated as dead. */
export const TAGGING_STALE_MS = 30 * 60_000;

/** A job still QUEUED after this long was never picked up (no worker); release the slot so the person can retry. */
export const TAGGING_QUEUED_STALE_MS = 5 * 60_000;

/** Atomically claims the tagging slot (row-locked). Returns false when a fresh run is already queued or running. */
export async function claimTagging(orgId: string, total: number, nowMs = Date.now()): Promise<boolean> {
  return mutateOrgConfig(orgId, (raw) => {
    const ns = creativeNs(raw);
    const cur = parseAiHooksConfig(raw).tagging;
    const ref = cur.startedAt ? Date.parse(cur.startedAt) : 0;
    const busy = (cur.status === "RUNNING" || cur.status === "QUEUED") && (!ref || nowMs - ref < TAGGING_STALE_MS);
    if (busy) return { config: raw, result: false };
    const next = taggingStateSchema.parse({ status: "QUEUED", total, startedAt: new Date(nowMs).toISOString() });
    return { config: { ...raw, creative: { ...ns, aiHooksTagging: next } }, result: true };
  });
}
