import type { Platform } from "@prisma/client";
import { z } from "zod";
import { googleAdsMutate, googleAdsSearch } from "@/lib/integrations/google-ads/client";
import { graphPost, graphRequest } from "@/lib/integrations/meta/client";
import { getAccessToken } from "@/lib/integrations/token";
import { fromMinorUnits, toMicros, toMinorUnits } from "@/lib/money";

export type ControlledCampaign = {
  platform: Platform;
  externalId: string;
  accountExternalId: string;
  integrationId: string;
  currency: string;
};

const successSchema = z.object({ success: z.boolean().optional() }).passthrough();

export async function setCampaignStatus(campaign: ControlledCampaign, active: boolean) {
  const token = await getAccessToken(campaign.integrationId);
  if (campaign.platform === "META") {
    await graphPost(campaign.externalId, token, { status: active ? "ACTIVE" : "PAUSED" }, successSchema);
    return active ? "ACTIVE" : "PAUSED";
  }
  if (campaign.platform === "GOOGLE_ADS") {
    await googleAdsMutate(token, campaign.accountExternalId, "campaigns", [{
      update: {
        resourceName: `customers/${campaign.accountExternalId}/campaigns/${campaign.externalId}`,
        status: active ? "ENABLED" : "PAUSED",
      },
      updateMask: "status",
    }]);
    return active ? "ENABLED" : "PAUSED";
  }
  throw new Error("Campaign status changes are only supported for Meta and Google Ads.");
}

export type BudgetChange = { previous: number; next: number };

/** Scales the campaign daily budget by `multiplier`, clamped to [floor, cap] in account currency major units. */
export async function scaleCampaignDailyBudget(
  campaign: ControlledCampaign,
  multiplier: number,
  limits: { floor?: number; cap?: number } = {},
): Promise<BudgetChange> {
  const token = await getAccessToken(campaign.integrationId);
  // Limits only stop a change early; they never move the budget against the requested direction.
  const clamp = (previous: number) => {
    const scaled = previous * multiplier;
    return multiplier >= 1
      ? Math.max(previous, Math.min(limits.cap ?? Number.POSITIVE_INFINITY, scaled))
      : Math.min(previous, Math.max(limits.floor ?? 0, scaled));
  };

  if (campaign.platform === "META") {
    const current = await graphRequest(
      campaign.externalId,
      token,
      new URLSearchParams({ fields: "daily_budget" }),
      z.object({ daily_budget: z.string().optional() }),
    );
    if (!current.daily_budget) {
      throw new Error("Campaign has no campaign-level daily budget (it may use ad set budgets).");
    }
    const previous = fromMinorUnits(Number(current.daily_budget), campaign.currency);
    const next = clamp(previous);
    if (next === previous) return { previous, next };
    await graphPost(
      campaign.externalId,
      token,
      { daily_budget: toMinorUnits(next, campaign.currency) },
      successSchema,
    );
    return { previous, next };
  }

  if (campaign.platform === "GOOGLE_ADS") {
    const rows = await googleAdsSearch(
      token,
      campaign.accountExternalId,
      `SELECT campaign.id, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared
       FROM campaign WHERE campaign.id = ${BigInt(campaign.externalId)}`,
    );
    const budget = z.object({
      campaignBudget: z.object({
        resourceName: z.string(),
        amountMicros: z.string(),
        explicitlyShared: z.boolean().optional(),
      }),
    }).safeParse(rows[0]);
    if (!budget.success) throw new Error("Campaign budget was not found in Google Ads.");
    if (budget.data.campaignBudget.explicitlyShared) {
      throw new Error("Campaign uses a shared budget; changing it would affect other campaigns.");
    }
    const previous = Number(budget.data.campaignBudget.amountMicros) / 1_000_000;
    const next = clamp(previous);
    if (next === previous) return { previous, next };
    await googleAdsMutate(token, campaign.accountExternalId, "campaignBudgets", [{
      update: { resourceName: budget.data.campaignBudget.resourceName, amountMicros: String(toMicros(Math.round(next * 100) / 100)) },
      updateMask: "amount_micros",
    }]);
    return { previous, next };
  }
  throw new Error("Budget changes are only supported for Meta and Google Ads.");
}
