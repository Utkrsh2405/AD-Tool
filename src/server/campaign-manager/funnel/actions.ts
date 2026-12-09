"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FunnelStage } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { fail, guard, NO_PERMISSION, type ActionResult } from "@/server/settings/common";
import { getCmConfig, saveCmConfig } from "@/server/campaign-manager/config/settings";
import { previewFunnel, type FunnelPreview, type FunnelRuleLite, type Stage } from "@/lib/campaign-manager/funnel";

const STAGES = ["TOP", "MID", "BOTTOM"] as const;
const ruleInput = z.object({
  name: z.string().trim().min(1, "Give the rule a name.").max(60),
  stage: z.enum(STAGES),
  nameContains: z.string().trim().max(80).optional().default(""),
  objective: z.string().trim().max(60).optional().default(""),
  category: z.enum(["", "PERFORMANCE", "BRANDING", "RETENTION"]).optional().default(""),
  tag: z.string().trim().max(40).optional().default(""),
}).refine((v) => v.nameContains || v.objective || v.category || v.tag, { message: "Add at least one condition (name, objective, category or tag)." });
const MAX_RULES = 50;
const refresh = () => { revalidatePath("/campaign-manager/config"); };

function toMatch(v: z.infer<typeof ruleInput>) {
  return { ...(v.nameContains && { nameContains: v.nameContains }), ...(v.objective && { objective: v.objective }), ...(v.category && { category: v.category }), ...(v.tag && { tag: v.tag }) };
}

export async function saveFunnelRuleAction(id: string | null, input: unknown): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const p = ruleInput.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the rule.");
  const match = toMatch(p.data);
  if (id) {
    const cur = await db.funnelRule.findFirst({ where: { id, orgId: ctx.orgId } });
    if (!cur) return fail("Rule not found.");
    await db.funnelRule.update({ where: { id }, data: { name: p.data.name, stage: p.data.stage, match } });
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.update", entity: "FunnelRule", entityId: id, before: { name: cur.name, stage: cur.stage, match: cur.match as object }, after: { name: p.data.name, stage: p.data.stage, match } });
  } else {
    if ((await db.funnelRule.count({ where: { orgId: ctx.orgId } })) >= MAX_RULES) return fail(`You can have up to ${MAX_RULES} rules.`);
    const last = await db.funnelRule.aggregate({ where: { orgId: ctx.orgId }, _max: { priority: true } });
    const r = await db.funnelRule.create({ data: { orgId: ctx.orgId, name: p.data.name, stage: p.data.stage, match, priority: (last._max.priority ?? 0) + 10 } });
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.create", entity: "FunnelRule", entityId: r.id, after: { name: p.data.name, stage: p.data.stage, match } });
  }
  refresh();
  return { ok: true, message: "Rule saved. Use Check and apply to update campaigns." };
}

export async function toggleFunnelRuleAction(id: string, isEnabled: boolean): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.funnelRule.updateMany({ where: { id, orgId: ctx.orgId }, data: { isEnabled } });
  if (!r.count) return fail("Rule not found.");
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.toggle", entity: "FunnelRule", entityId: id, after: { isEnabled } });
  refresh();
  return { ok: true, message: isEnabled ? "Rule turned on." : "Rule turned off." };
}

export async function deleteFunnelRuleAction(id: string): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.funnelRule.deleteMany({ where: { id, orgId: ctx.orgId } });
  if (!r.count) return fail("Rule not found.");
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.delete", entity: "FunnelRule", entityId: id });
  refresh();
  return { ok: true, message: "Rule deleted. Campaigns keep their current stage." };
}

export async function moveFunnelRuleAction(id: string, dir: "up" | "down"): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const rules = await db.funnelRule.findMany({ where: { orgId: ctx.orgId }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] });
  const i = rules.findIndex((r) => r.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= rules.length) return fail("It cannot move further.");
  const order = rules.map((r) => r.id);
  [order[i], order[j]] = [order[j]!, order[i]!];
  await db.$transaction(order.map((rid, n) => db.funnelRule.update({ where: { id: rid }, data: { priority: (n + 1) * 10 } })));
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.reorder", entity: "FunnelRule", entityId: id, after: { dir } });
  refresh();
  return { ok: true, message: "Order updated." };
}

async function load(orgId: string) {
  const [rules, campaigns, cfg] = await Promise.all([
    db.funnelRule.findMany({ where: { orgId } }),
    db.campaign.findMany({ where: { adAccount: { orgId } }, select: { id: true, name: true, objective: true, spendCategory: true, funnelStage: true, tagLinks: { select: { tag: { select: { name: true } } } } }, take: 5000 }),
    getCmConfig(orgId),
  ]);
  const lite: FunnelRuleLite[] = rules.map((r) => ({ id: r.id, name: r.name, priority: r.priority, isEnabled: r.isEnabled, match: (r.match ?? {}) as FunnelRuleLite["match"], stage: r.stage as Stage }));
  const cs = campaigns.map((c) => ({ id: c.id, name: c.name, objective: c.objective, category: c.spendCategory as string, tags: c.tagLinks.map((l) => l.tag.name), funnelStage: c.funnelStage as Stage }));
  return { lite, cs, manual: new Set(cfg.funnelManualIds) };
}

/** Dry run: changes nothing. */
export async function previewFunnelAction(): Promise<ActionResult<{ preview: FunnelPreview }>> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const { lite, cs, manual } = await load(ctx.orgId);
  const preview = previewFunnel(lite, cs, manual);
  return { ok: true, preview, message: `${preview.willChange} of ${preview.total} campaigns would change.` };
}

/** Applies to Campaign.funnelStage (an AdPilot label only; nothing is sent to ad platforms). Manual choices are kept. */
export async function applyFunnelAction(): Promise<ActionResult<{ changed: number }>> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const { lite, cs, manual } = await load(ctx.orgId);
  const preview = previewFunnel(lite, cs, manual);
  const byStage = new Map<Stage, string[]>();
  for (const c of preview.changes) byStage.set(c.to, [...(byStage.get(c.to) ?? []), c.id]);
  for (const [stage, ids] of byStage) await db.campaign.updateMany({ where: { id: { in: ids }, adAccount: { orgId: ctx.orgId } }, data: { funnelStage: stage as FunnelStage } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "funnel_rule.apply", entity: "Campaign", after: { changed: preview.willChange, skippedManual: preview.skippedManual, unmatched: preview.unmatched } });
  refresh();
  revalidatePath("/campaigns");
  return { ok: true, changed: preview.willChange, message: `Updated ${preview.willChange} campaign${preview.willChange === 1 ? "" : "s"}. ${preview.skippedManual} manual choice${preview.skippedManual === 1 ? "" : "s"} kept.` };
}

/** Manual override: AUTO hands the campaign back to the rules. */
export async function setCampaignStageAction(campaignId: string, stage: "TOP" | "MID" | "BOTTOM" | "AUTO"): Promise<ActionResult> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const c = await db.campaign.findFirst({ where: { id: campaignId, adAccount: { orgId: ctx.orgId } }, select: { id: true, funnelStage: true } });
  if (!c) return fail("Campaign not found.");
  const cfg = await getCmConfig(ctx.orgId);
  const rest = cfg.funnelManualIds.filter((x) => x !== campaignId);
  if (stage === "AUTO") await saveCmConfig(ctx.orgId, { funnelManualIds: rest });
  else {
    await db.campaign.update({ where: { id: campaignId }, data: { funnelStage: stage } });
    await saveCmConfig(ctx.orgId, { funnelManualIds: [...rest, campaignId] });
  }
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign.funnel_stage", entity: "Campaign", entityId: campaignId, before: { stage: c.funnelStage }, after: { stage } });
  refresh();
  return { ok: true, message: stage === "AUTO" ? "Handed back to your rules." : "Stage set. Rules will not change it." };
}
