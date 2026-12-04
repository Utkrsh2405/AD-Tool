import { Platform } from "@prisma/client";
import { z } from "zod";
import {
  buildGoogleBudgetOperation,
  buildGoogleCampaignOperation,
  buildMetaCampaignParams,
  planConfigurationSchema,
  utmSchema,
} from "@/lib/campaign-plans/plan";
import { googleAdsMutate } from "@/lib/integrations/google-ads/client";
import { graphPost } from "@/lib/integrations/meta/client";
import { getAccessToken } from "@/lib/integrations/token";
import { prisma } from "@/lib/prisma";

export const PlanStatus = {
  DRAFT: "DRAFT",
  PUBLISHING: "PUBLISHING",
  PUBLISHED: "PUBLISHED",
  FAILED: "FAILED",
} as const;

/** Creates the campaign in the ad platform as PAUSED so nothing spends until someone reviews and enables it. */
export async function publishCampaignPlan(planId: string, workspaceId: string) {
  // Claiming the plan atomically prevents double-publishing from concurrent clicks.
  const claimed = await prisma.campaignPlan.updateMany({
    where: { id: planId, workspaceId, status: { in: [PlanStatus.DRAFT, PlanStatus.FAILED] }, externalCampaignId: null },
    data: { status: PlanStatus.PUBLISHING, lastError: null },
  });
  if (claimed.count === 0) throw new Error("Plan is already published or publishing.");
  const plan = await prisma.campaignPlan.findUniqueOrThrow({ where: { id: planId } });

  try {
    const config = planConfigurationSchema.parse(plan.configuration);
    const utm = utmSchema.parse(plan.utmParameters);
    const account = await prisma.adAccount.findFirst({
      where: { id: config.adAccountId, workspaceId, platform: plan.platform },
      select: { id: true, externalId: true, currency: true, integrationId: true, integration: { select: { status: true } } },
    });
    if (!account) throw new Error("Ad account is no longer connected to this workspace.");
    if (account.integration.status !== "CONNECTED") throw new Error("Reconnect the ad platform before publishing.");
    const token = await getAccessToken(account.integrationId);

    let externalCampaignId: string;
    if (plan.platform === Platform.META) {
      const created = await graphPost(
        `act_${account.externalId}/campaigns`,
        token,
        buildMetaCampaignParams(plan.name, config, account.currency ?? "USD"),
        z.object({ id: z.string() }),
      );
      externalCampaignId = created.id;
    } else if (plan.platform === Platform.GOOGLE_ADS) {
      const [budget] = await googleAdsMutate(token, account.externalId, "campaignBudgets", [
        buildGoogleBudgetOperation(plan.name, config),
      ]);
      if (!budget) throw new Error("Google Ads did not return a campaign budget.");
      const [campaign] = await googleAdsMutate(token, account.externalId, "campaigns", [
        buildGoogleCampaignOperation(plan.name, config, utm, budget.resourceName),
      ]);
      if (!campaign) throw new Error("Google Ads did not return a campaign.");
      externalCampaignId = campaign.resourceName.split("/").pop() ?? campaign.resourceName;
    } else {
      throw new Error("Campaign plans can only be published to Meta or Google Ads.");
    }

    await prisma.campaignPlan.update({
      where: { id: plan.id },
      data: { status: PlanStatus.PUBLISHED, externalCampaignId, publishedAt: new Date(), lastError: null },
    });
    return externalCampaignId;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 2000) : "Unknown publish error.";
    await prisma.campaignPlan.update({ where: { id: plan.id }, data: { status: PlanStatus.FAILED, lastError: message } });
    throw new Error(message);
  }
}
