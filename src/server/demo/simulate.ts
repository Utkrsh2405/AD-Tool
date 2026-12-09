import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { checkBudgetChange } from "@/server/campaigns/guards";
import type { CampaignDraftSpec, EntityChange, EntityLevel, PublishResult } from "@/lib/campaigns/types";
import { DEMO_NOTE } from "./guard";

type Platform = "META" | "GOOGLE";
export interface SimChangeResult {
  ok: boolean;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  error?: string;
  needsConfirmation?: { reason: string };
}

/**
 * Applies a change to the LOCAL rows only (no ad platform is called) and records it in the audit log.
 * Money guards still apply so the demo behaves exactly like the real thing.
 */
export async function simulateChange(a: {
  orgId: string; userId: string | null; platform: Platform; level: EntityLevel; localId: string; externalId: string;
  currentBudget: number | null; change: EntityChange; confirmedLargeIncrease?: boolean; ruleMaxBudgetCap?: number | null;
}): Promise<SimChangeResult> {
  const newBudget = a.change.dailyBudget ?? a.change.lifetimeBudget;
  if (newBudget !== undefined) {
    const d = checkBudgetChange({
      before: a.currentBudget, after: newBudget, confirmedLargeIncrease: a.confirmedLargeIncrease,
      automated: a.userId === null, ruleMaxBudgetCap: a.ruleMaxBudgetCap,
    });
    if (!d.ok) return "needsConfirmation" in d ? { ok: false, needsConfirmation: d.needsConfirmation } : { ok: false, error: d.error };
  }
  const before: Record<string, unknown> = { budget: a.currentBudget };
  if (a.level === "CAMPAIGN") {
    const data: Prisma.CampaignUpdateInput = {};
    if (a.change.status) data.status = a.change.status;
    if (newBudget !== undefined) data.budget = newBudget;
    if (a.change.targetRoas !== undefined) data.targetRoas = a.change.targetRoas;
    await db.campaign.update({ where: { id: a.localId }, data });
    if (a.change.status) await db.adSet.updateMany({ where: { campaignId: a.localId }, data: { status: a.change.status } });
  } else {
    const data: Prisma.AdSetUpdateInput = {};
    if (a.change.status) data.status = a.change.status;
    if (newBudget !== undefined) data.budget = newBudget;
    if (a.change.bidAmount !== undefined) data.bidAmount = a.change.bidAmount;
    await db.adSet.update({ where: { id: a.localId }, data });
  }
  const after = { ...a.change, simulated: true, note: DEMO_NOTE };
  await logAudit({
    orgId: a.orgId, userId: a.userId, action: `${a.platform.toLowerCase()}.${a.level.toLowerCase()}.update`, entity: a.level, entityId: a.externalId,
    before: before as Prisma.InputJsonValue, after: after as unknown as Prisma.InputJsonValue,
  });
  return { ok: true, before, after };
}

/** Copies a campaign or ad set (with its children) locally, always PAUSED. Returns the copy's external id. */
export async function simulateDuplicate(a: { orgId: string; userId: string; platform: Platform; level: EntityLevel; localId: string; externalId: string }): Promise<string | null> {
  const newExt = `demo-copy-${randomUUID().slice(0, 8)}`;
  if (a.level === "CAMPAIGN") {
    const c = await db.campaign.findUnique({ where: { id: a.localId }, include: { adSets: { include: { ads: true } } } });
    if (!c) return null;
    const { id: _id, adSets, ...rest } = c;
    const copy = await db.campaign.create({ data: { ...rest, externalId: newExt, name: `${c.name} (copy)`, status: "PAUSED" } });
    for (const s of adSets) {
      const ns = await db.adSet.create({ data: { campaignId: copy.id, externalId: `${newExt}-s${s.id.slice(-4)}`, name: s.name, status: "PAUSED", budget: s.budget, bidAmount: s.bidAmount, optimizationGoal: s.optimizationGoal } });
      await db.ad.createMany({ data: s.ads.map((ad) => ({ adSetId: ns.id, externalId: `${newExt}-a${ad.id.slice(-4)}`, name: ad.name, status: "PAUSED" as const, creativeId: ad.creativeId })) });
    }
  } else {
    const s = await db.adSet.findUnique({ where: { id: a.localId }, include: { ads: true } });
    if (!s) return null;
    const ns = await db.adSet.create({ data: { campaignId: s.campaignId, externalId: newExt, name: `${s.name} (copy)`, status: "PAUSED", budget: s.budget, bidAmount: s.bidAmount, optimizationGoal: s.optimizationGoal } });
    await db.ad.createMany({ data: s.ads.map((ad) => ({ adSetId: ns.id, externalId: `${newExt}-a${ad.id.slice(-4)}`, name: ad.name, status: "PAUSED" as const, creativeId: ad.creativeId })) });
  }
  await logAudit({ orgId: a.orgId, userId: a.userId, action: `${a.platform.toLowerCase()}.${a.level.toLowerCase()}.duplicate`, entity: a.level, entityId: a.externalId, after: { newId: newExt, paused: true, simulated: true, note: DEMO_NOTE } });
  return newExt;
}

/** Fake platform ids for a demo publish; publish-support then writes the local Campaign/AdSet/Ad rows from them. */
export function simulatePublish(platform: Platform, spec: CampaignDraftSpec): PublishResult {
  const id = randomUUID().slice(0, 8);
  const nAds = platform === "META" ? (spec.meta?.creatives.length ?? 1) : 0;
  return {
    platform, ok: true,
    created: { campaignId: `demo-new-c-${id}`, adSetIds: [`demo-new-s-${id}`], adIds: Array.from({ length: nAds }, (_, i) => `demo-new-a-${id}-${i + 1}`), other: { demo: ["true"] } },
  };
}

/** Marks every ProductSetSync of a demo catalog as pushed, locally. */
export async function simulatePush(syncId: string): Promise<number> {
  const s = await db.productSetSync.findUnique({ where: { id: syncId }, select: { productSetId: true } });
  const count = s ? await db.productSetMember.count({ where: { productSetId: s.productSetId } }) : 0;
  await db.productSetSync.update({
    where: { id: syncId }, data: { lastStatus: "SUCCESS", lastError: null, lastPushedAt: new Date(), pushedCount: count, memberHash: `demo-${count}` },
  });
  return count;
}
