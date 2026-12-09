"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { fail, guard, NO_PERMISSION, type ActionResult } from "@/server/settings/common";
import { getCmConfig, saveCmConfig } from "@/server/campaign-manager/config/settings";
import { autoTagPreview, HEX } from "@/lib/campaign-manager/tags";

const tagInput = z.object({
  name: z.string().trim().min(1, "Give the tag a name.").max(40, "Keep the name under 40 characters."),
  color: z.string().regex(HEX, "Pick a colour."),
  kind: z.enum(["OWNERSHIP", "CUSTOM"]),
});
const MAX_TAGS = 100;
const refresh = () => { revalidatePath("/campaign-manager/tags"); revalidatePath("/campaigns"); };

export async function createTagAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const p = tagInput.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the tag details.");
  if ((await db.campaignTag.count({ where: { orgId: ctx.orgId } })) >= MAX_TAGS) return fail(`You can have up to ${MAX_TAGS} tags.`);
  if (await db.campaignTag.findFirst({ where: { orgId: ctx.orgId, name: { equals: p.data.name, mode: "insensitive" } } })) return fail("A tag with this name already exists.");
  const t = await db.campaignTag.create({ data: { orgId: ctx.orgId, ...p.data } });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign_tag.create", entity: "CampaignTag", entityId: t.id, after: p.data });
  refresh();
  return { ok: true, message: `Tag "${t.name}" created.`, id: t.id };
}

export async function updateTagAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const p = tagInput.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the tag details.");
  const cur = await db.campaignTag.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!cur) return fail("Tag not found.");
  const dup = await db.campaignTag.findFirst({ where: { orgId: ctx.orgId, id: { not: id }, name: { equals: p.data.name, mode: "insensitive" } } });
  if (dup) return fail("A tag with this name already exists.");
  await db.campaignTag.update({ where: { id }, data: p.data });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign_tag.update", entity: "CampaignTag", entityId: id, before: { name: cur.name, color: cur.color, kind: cur.kind }, after: p.data });
  refresh();
  return { ok: true, message: "Tag updated." };
}

export async function deleteTagAction(id: string): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  const cur = await db.campaignTag.findFirst({ where: { id, orgId: ctx.orgId }, include: { _count: { select: { links: true } } } });
  if (!cur) return fail("Tag not found.");
  await db.campaignTag.delete({ where: { id } });
  const cfg = await getCmConfig(ctx.orgId);
  if (cfg.autoTagRules.some((r) => r.tagId === id)) await saveCmConfig(ctx.orgId, { autoTagRules: cfg.autoTagRules.filter((r) => r.tagId !== id) });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign_tag.delete", entity: "CampaignTag", entityId: id, before: { name: cur.name, campaigns: cur._count.links } });
  refresh();
  return { ok: true, message: `Tag "${cur.name}" deleted. Your campaigns are not changed.` };
}

/** Add or remove one tag on many campaigns. Only changes labels inside AdPilot, never the ad platform. */
export async function assignTagAction(tagId: string, campaignIds: string[], mode: "add" | "remove"): Promise<ActionResult<{ count: number }>> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const ids = [...new Set(z.array(z.string().max(40)).max(2000).parse(campaignIds))];
  if (!ids.length) return fail("Select at least one campaign.");
  const tag = await db.campaignTag.findFirst({ where: { id: tagId, orgId: ctx.orgId } });
  if (!tag) return fail("Tag not found.");
  const owned = await db.campaign.findMany({ where: { id: { in: ids }, adAccount: { orgId: ctx.orgId } }, select: { id: true } });
  const ok = owned.map((c) => c.id);
  if (!ok.length) return fail("Those campaigns were not found.");
  let count = 0;
  if (mode === "add") count = (await db.campaignTagLink.createMany({ data: ok.map((campaignId) => ({ tagId, campaignId })), skipDuplicates: true })).count;
  else count = (await db.campaignTagLink.deleteMany({ where: { tagId, campaignId: { in: ok } } })).count;
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: mode === "add" ? "campaign_tag.assign" : "campaign_tag.unassign", entity: "CampaignTag", entityId: tagId, after: { count, campaigns: ok.slice(0, 50) } });
  refresh();
  return { ok: true, count, message: mode === "add" ? `Tagged ${count} campaign${count === 1 ? "" : "s"} "${tag.name}".` : `Removed "${tag.name}" from ${count} campaign${count === 1 ? "" : "s"}.` };
}

async function campaignsWithTags(orgId: string) {
  const rows = await db.campaign.findMany({ where: { adAccount: { orgId } }, select: { id: true, name: true, tagLinks: { select: { tagId: true } } }, take: 5000 });
  return rows.map((c) => ({ id: c.id, name: c.name, tagIds: c.tagLinks.map((l) => l.tagId) }));
}

export async function previewAutoTagAction(tagId: string, nameContains: string): Promise<ActionResult<{ matches: { id: string; name: string }[] }>> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const needle = nameContains.trim();
  if (!needle || needle.length > 80) return fail("Type the words to look for in campaign names.");
  if (!(await db.campaignTag.findFirst({ where: { id: tagId, orgId: ctx.orgId } }))) return fail("Pick a tag.");
  const m = autoTagPreview({ tagId, nameContains: needle }, await campaignsWithTags(ctx.orgId));
  return { ok: true, message: `${m.length} campaign${m.length === 1 ? "" : "s"} would be tagged.`, matches: m.slice(0, 200).map((c) => ({ id: c.id, name: c.name })) };
}

/** Optionally saves the rule, and applies it to existing campaigns now. */
export async function applyAutoTagAction(tagId: string, nameContains: string, save: boolean): Promise<ActionResult<{ count: number }>> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const needle = nameContains.trim();
  if (!needle || needle.length > 80) return fail("Type the words to look for in campaign names.");
  const tag = await db.campaignTag.findFirst({ where: { id: tagId, orgId: ctx.orgId } });
  if (!tag) return fail("Pick a tag.");
  const m = autoTagPreview({ tagId, nameContains: needle }, await campaignsWithTags(ctx.orgId));
  const r = m.length ? await db.campaignTagLink.createMany({ data: m.map((c) => ({ tagId, campaignId: c.id })), skipDuplicates: true }) : { count: 0 };
  if (save) {
    const cfg = await getCmConfig(ctx.orgId);
    if (cfg.autoTagRules.length < 50 && !cfg.autoTagRules.some((x) => x.tagId === tagId && x.nameContains.toLowerCase() === needle.toLowerCase())) {
      await saveCmConfig(ctx.orgId, { autoTagRules: [...cfg.autoTagRules, { id: Math.random().toString(36).slice(2, 10), tagId, nameContains: needle }] });
    }
  }
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign_tag.auto_apply", entity: "CampaignTag", entityId: tagId, after: { nameContains: needle, count: r.count, saved: save } });
  refresh();
  return { ok: true, count: r.count, message: `Tagged ${r.count} campaign${r.count === 1 ? "" : "s"} "${tag.name}".` };
}

export async function removeAutoTagRuleAction(ruleId: string): Promise<ActionResult> {
  const ctx = await guard("MARKETER");
  if (!ctx) return fail(NO_PERMISSION);
  const cfg = await getCmConfig(ctx.orgId);
  await saveCmConfig(ctx.orgId, { autoTagRules: cfg.autoTagRules.filter((r) => r.id !== ruleId) });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "campaign_tag.rule_remove", entity: "OrgSettings", entityId: ruleId });
  refresh();
  return { ok: true, message: "Rule removed. Tags already added stay." };
}
