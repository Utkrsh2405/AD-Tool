import { z } from "zod";
import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import { DEFAULT_PREFS, type AgentPrefs } from "./types";

export const prefsSchema = z.object({
  aggressiveness: z.enum(["careful", "balanced", "bold"]),
  allow: z.object({ budgetShifts: z.boolean(), pauses: z.boolean(), creativeSwaps: z.boolean(), productExclusions: z.boolean() }),
  minSpendInr: z.number().finite().min(0).max(10_000_000),
  windowDays: z.number().int().min(3).max(14),
  requireApproval: z.boolean(),
  roasTarget: z.number().finite().min(0.1).max(100).nullable(),
});

/** Merges whatever is stored over the defaults so old or partial data never breaks the page. */
export function parsePrefs(raw: unknown): AgentPrefs {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const merged = { ...DEFAULT_PREFS, ...o, allow: { ...DEFAULT_PREFS.allow, ...((o.allow as object) ?? {}) } };
  const p = prefsSchema.safeParse(merged);
  return p.success ? p.data : DEFAULT_PREFS;
}

export async function getPrefs(orgId: string): Promise<AgentPrefs> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const cfg = row?.config && typeof row.config === "object" && !Array.isArray(row.config) ? (row.config as Record<string, unknown>) : {};
  return parsePrefs(cfg.bleedAgent);
}

export async function savePrefs(orgId: string, raw: unknown): Promise<{ ok: true; prefs: AgentPrefs } | { ok: false; error: string }> {
  const p = prefsSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Please check your settings." };
  await mutateOrgConfig(orgId, (cfg) => ({ config: { ...cfg, bleedAgent: p.data }, result: null }));
  return { ok: true, prefs: p.data };
}

/** ROAS target: the agent setting wins, then this month's total target from Targets, then a plain default. */
export async function resolveRoasTarget(orgId: string, prefs: AgentPrefs, now = new Date()): Promise<{ value: number; source: "AGENT" | "TARGETS" | "DEFAULT" }> {
  if (prefs.roasTarget != null) return { value: prefs.roasTarget, source: "AGENT" };
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const t = await db.target.findFirst({ where: { orgId, month, platform: null }, select: { roasTarget: true } });
  if (t?.roasTarget != null && Number(t.roasTarget) > 0) return { value: Number(t.roasTarget), source: "TARGETS" };
  const any = await db.target.findFirst({ where: { orgId, roasTarget: { not: null } }, orderBy: { month: "desc" }, select: { roasTarget: true } });
  if (any?.roasTarget != null && Number(any.roasTarget) > 0) return { value: Number(any.roasTarget), source: "TARGETS" };
  return { value: 2, source: "DEFAULT" };
}
