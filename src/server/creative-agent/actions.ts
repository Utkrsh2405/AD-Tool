"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { getAiHooksConfig } from "@/server/ai-hooks/config";
import { allDimensions, loadRealView } from "@/server/ai-hooks/data";
import { presetRange } from "@/server/analytics/filters";
import { buildEvidence } from "./evidence";
import { composeBrief, saveBrief } from "./service";

/** Writes this week's direction from AI Hooks data. Costs a few paise of AI budget, so it only runs when asked. */
export async function generateAgentBriefAction(): Promise<{ ok: true; isSample: boolean } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to create the weekly direction." };
  const cfg = await getAiHooksConfig(ctx.orgId);
  if (!cfg.enabled) return { ok: false, error: "Turn on AI Hooks first. The Creative Agent only uses AI Hooks data." };
  const range = presetRange("30d", "Asia/Kolkata", new Date());
  const real = await loadRealView(ctx.orgId, range, "ALL", await allDimensions(ctx.orgId));
  const ev = buildEvidence(real.tables);
  if (!ev.items.length) return { ok: false, error: "There is not enough tagged ad data yet to find clear winners. Tag more creatives first." };
  const stored = await composeBrief(ctx.orgId, ev, false);
  await saveBrief(ctx.orgId, stored);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "creative-agent.brief.created", entity: "OrgSettings", after: { weekOf: stored.weekOf, isSample: stored.isSample, recommendations: stored.brief.recommendations.length } });
  revalidatePath("/creative-manager/agent");
  return { ok: true, isSample: stored.isSample };
}
