import { z } from "zod";
import { mutateOrgConfig } from "@/server/org-settings";
import { db } from "@/server/db";
import { generateStructured } from "@/server/ai/client";
import { addDays, todayIn } from "@/server/analytics/filters";
import { AGENT_SYSTEM, briefSchema, evidencePrompt, resolveBrief, sampleBrief, type ResolvedBrief } from "./compose";
import type { Evidence } from "./evidence";

export interface StoredBrief {
  weekOf: string;
  generatedAt: string;
  /** True when the wording is built-in sample text (no AI key, budget reached, or sample data), never real AI. */
  isSample: boolean;
  note: string | null;
  brief: ResolvedBrief;
}

/** Monday of the current week in India time. */
export function weekStartIst(now: Date = new Date()): string {
  const today = todayIn("Asia/Kolkata", now);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(today, -((dow + 6) % 7));
}

/** Pure wording step. `sourceIsSample` = the hooks data itself is made up: no AI call, no cost. */
export async function composeBrief(orgId: string, ev: Evidence, sourceIsSample: boolean): Promise<StoredBrief> {
  const base = { weekOf: weekStartIst(), generatedAt: new Date().toISOString() };
  const fallback = () => resolveBrief(sampleBrief(ev), ev);
  if (sourceIsSample) return { ...base, isSample: true, note: "Built from sample data.", brief: fallback() };
  const r = await generateStructured({
    orgId,
    feature: "creative.agent.weekly",
    system: AGENT_SYSTEM,
    user: evidencePrompt(ev),
    schema: briefSchema,
    maxTokens: 1200,
    sampleFactory: () => sampleBrief(ev),
  });
  if (r.ok) {
    const resolved = resolveBrief(r.data, ev);
    if (resolved.recommendations.length) return { ...base, isSample: r.isSample, note: r.note ?? null, brief: resolved };
    return { ...base, isSample: true, note: "The AI did not point at your numbers, so a built-in summary is shown instead.", brief: fallback() };
  }
  return { ...base, isSample: true, note: r.message, brief: resolveBrief(r.sample, ev) };
}

const storedSchema = z.object({ weekOf: z.string(), generatedAt: z.string(), isSample: z.boolean(), note: z.string().nullable(), brief: z.unknown() });

export async function getCachedBrief(orgId: string): Promise<StoredBrief | null> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const ns = (row?.config as Record<string, unknown> | null)?.creative as Record<string, unknown> | undefined;
  const p = storedSchema.safeParse(ns?.agentBrief);
  return p.success ? (p.data as unknown as StoredBrief) : null;
}

export async function saveBrief(orgId: string, b: StoredBrief): Promise<void> {
  await mutateOrgConfig(orgId, (raw) => {
    const ns = raw.creative && typeof raw.creative === "object" ? (raw.creative as Record<string, unknown>) : {};
    return { config: { ...raw, creative: { ...ns, agentBrief: b } }, result: undefined };
  });
}
