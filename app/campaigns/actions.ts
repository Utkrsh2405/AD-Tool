"use server";

import { MembershipRole, Platform } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspaceRole } from "@/lib/authorization";
import { defaultUtm, planConfigurationSchema, utmSchema, type CampaignGoal } from "@/lib/campaign-plans/plan";
import { PlanStatus, publishCampaignPlan } from "@/lib/campaign-plans/publish";
import { prisma } from "@/lib/prisma";
import { formWorkspaceId, noticeRedirect } from "@/lib/workspace-context";

const PATH = "/campaigns";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function createCampaignPlanAction(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const name = z.string().trim().min(2).max(120).safeParse(formData.get("name"));
  if (!name.success) noticeRedirect(PATH, workspaceId, { error: "Enter a campaign name (2–120 characters)." });

  const accountIds = [text(formData, "metaAccountId"), text(formData, "googleAccountId")].filter(Boolean);
  if (accountIds.length === 0) noticeRedirect(PATH, workspaceId, { error: "Choose at least one Meta or Google Ads account." });
  const accounts = await prisma.adAccount.findMany({
    where: { id: { in: accountIds }, workspaceId, platform: { in: [Platform.META, Platform.GOOGLE_ADS] } },
    select: { id: true, platform: true },
  });
  if (accounts.length !== accountIds.length) noticeRedirect(PATH, workspaceId, { error: "Selected ad account was not found." });

  const groupId = randomUUID();
  const rows = [];
  for (const account of accounts) {
    const platform = account.platform as "META" | "GOOGLE_ADS";
    const config = planConfigurationSchema.safeParse({
      goal: text(formData, "goal") as CampaignGoal,
      adAccountId: account.id,
      dailyBudget: Number(text(formData, platform === "META" ? "metaDailyBudget" : "googleDailyBudget") || text(formData, "dailyBudget")),
      startDate: text(formData, "startDate") || undefined,
      endDate: text(formData, "endDate") || undefined,
      landingPageUrl: text(formData, "landingPageUrl"),
      googleChannelType: text(formData, "googleChannelType") || "SEARCH",
      groupId,
    });
    if (!config.success) {
      noticeRedirect(PATH, workspaceId, { error: config.error.issues[0]?.message ?? "Campaign settings are invalid." });
    }
    const defaults = defaultUtm(platform, name.data);
    const utm = utmSchema.safeParse({
      source: text(formData, platform === "META" ? "metaUtmSource" : "googleUtmSource") || defaults.source,
      medium: text(formData, platform === "META" ? "metaUtmMedium" : "googleUtmMedium") || defaults.medium,
      campaign: text(formData, "utmCampaign") || defaults.campaign,
      content: text(formData, "utmContent") || undefined,
    });
    if (!utm.success) noticeRedirect(PATH, workspaceId, { error: utm.error.issues[0]?.message ?? "UTM parameters are invalid." });
    rows.push({
      workspaceId,
      platform,
      name: name.data,
      campaignType: platform === "META" ? config.data.goal : config.data.googleChannelType,
      status: PlanStatus.DRAFT,
      configuration: config.data,
      utmParameters: utm.data,
    });
  }
  await prisma.campaignPlan.createMany({ data: rows });
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `Draft "${name.data}" created for ${rows.length} channel${rows.length === 1 ? "" : "s"}.` });
}

export async function publishCampaignPlansAction(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const planIds = formData.getAll("planId").filter((value): value is string => typeof value === "string" && value.length > 0);
  if (planIds.length === 0) noticeRedirect(PATH, workspaceId, { error: "Choose a plan to publish." });

  const results = await Promise.allSettled(planIds.map((planId) => publishCampaignPlan(planId, workspaceId)));
  const failures = results.flatMap((result) => (result.status === "rejected" ? [String(result.reason instanceof Error ? result.reason.message : result.reason)] : []));
  revalidatePath(PATH);
  const published = results.length - failures.length;
  if (failures.length) {
    noticeRedirect(PATH, workspaceId, { error: `${published} published, ${failures.length} failed: ${failures.join("; ").slice(0, 400)}` });
  }
  noticeRedirect(PATH, workspaceId, { success: `${published} campaign${published === 1 ? "" : "s"} created as paused. Add ad sets/ad groups and creatives, then enable them in the ad platform.` });
}

export async function deleteCampaignPlanAction(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const deleted = await prisma.campaignPlan.deleteMany({
    where: { id: text(formData, "planId"), workspaceId, status: { in: [PlanStatus.DRAFT, PlanStatus.FAILED] } },
  });
  revalidatePath(PATH);
  if (deleted.count === 0) noticeRedirect(PATH, workspaceId, { error: "Only draft or failed plans can be deleted." });
  noticeRedirect(PATH, workspaceId, { success: "Draft deleted." });
}
