"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { bulkSetStatus, changeEntity, duplicateEntities, type ChangeResult, type EntityRef } from "@/server/campaigns/manage";
import { listAdsetsForCampaign, type AdsetListRow } from "@/server/campaign-manager/campaigns/query";
import type { EntityChange, EntityLevel } from "@/lib/campaigns/types";

function revalidateLists() { revalidatePath("/campaigns"); revalidatePath("/campaign-manager/campaigns"); }

const DENIED = "You need marketer access to change campaigns.";

export async function changeEntityAction(input: {
  platform: "META" | "GOOGLE";
  level: EntityLevel;
  externalId: string;
  change: EntityChange;
  confirmedLargeIncrease?: boolean;
}): Promise<ChangeResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: DENIED };
  const r = await changeEntity({ orgId: ctx.orgId, userId: ctx.userId, ...input });
  if (r.ok) revalidateLists();
  return r;
}

export async function duplicateEntitiesAction(items: EntityRef[]) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { results: items.map((i) => ({ externalId: i.externalId, ok: false, error: DENIED })) };
  const r = await duplicateEntities(ctx.orgId, items.slice(0, 25), ctx.userId);
  revalidateLists();
  return r;
}

export async function bulkSetStatusAction(items: EntityRef[], status: "ACTIVE" | "PAUSED") {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { results: items.map((i) => ({ externalId: i.externalId, ok: false, error: DENIED })) };
  const r = await bulkSetStatus(ctx.orgId, items.slice(0, 50), status, ctx.userId);
  revalidateLists();
  return r;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Read-only: ad sets of one campaign with metrics for the chosen range. */
export async function loadAdsetsAction(input: { platform: "META" | "GOOGLE"; campaignExtId: string; from: string; to: string }): Promise<{ ok: true; rows: AdsetListRow[] } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!DAY.test(input.from) || !DAY.test(input.to)) return { ok: false, error: "Pick a valid date range." };
  try {
    return { ok: true, rows: await listAdsetsForCampaign(ctx.orgId, input.platform, input.campaignExtId, input) };
  } catch {
    return { ok: false, error: "Could not load ad sets. Try again." };
  }
}
