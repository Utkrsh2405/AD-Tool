import { z } from "zod";
import { toMicros, toMinorUnits } from "@/lib/money";

export const campaignGoals = {
  SALES: { label: "Sales", meta: "OUTCOME_SALES" },
  TRAFFIC: { label: "Website traffic", meta: "OUTCOME_TRAFFIC" },
  LEADS: { label: "Leads", meta: "OUTCOME_LEADS" },
  AWARENESS: { label: "Awareness", meta: "OUTCOME_AWARENESS" },
} as const;
export type CampaignGoal = keyof typeof campaignGoals;

export const googleChannelTypes = { SEARCH: "Search", DISPLAY: "Display" } as const;
export type GoogleChannelType = keyof typeof googleChannelTypes;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const planConfigurationSchema = z.object({
  goal: z.enum(Object.keys(campaignGoals) as [CampaignGoal, ...CampaignGoal[]]),
  adAccountId: z.string().min(1),
  dailyBudget: z.number().positive().max(1_000_000),
  startDate: isoDay.optional(),
  endDate: isoDay.optional(),
  landingPageUrl: z.string().url().refine((url) => /^https?:\/\//.test(url), "Landing page must be an http(s) URL."),
  googleChannelType: z.enum(["SEARCH", "DISPLAY"]).default("SEARCH"),
  groupId: z.string().min(1),
}).refine((config) => !config.startDate || !config.endDate || config.startDate <= config.endDate, {
  message: "End date must be on or after the start date.",
});
export type PlanConfiguration = z.infer<typeof planConfigurationSchema>;

const utmValue = z.string().trim().max(100).regex(/^[\w.\-{}]*$/, "UTM values may use letters, numbers, _ . - and {macros}.");
export const utmSchema = z.object({
  source: utmValue.min(1),
  medium: utmValue.min(1),
  campaign: utmValue.min(1),
  content: utmValue.optional(),
});
export type UtmParameters = z.infer<typeof utmSchema>;

export function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 80);
}

export function defaultUtm(platform: "META" | "GOOGLE_ADS", campaignName: string): UtmParameters {
  return platform === "META"
    ? { source: "facebook", medium: "paid_social", campaign: slugify(campaignName) || "campaign" }
    : { source: "google", medium: "cpc", campaign: slugify(campaignName) || "campaign" };
}

export function utmQuery(utm: UtmParameters) {
  const entries: [string, string][] = [
    ["utm_source", utm.source],
    ["utm_medium", utm.medium],
    ["utm_campaign", utm.campaign],
  ];
  if (utm.content) entries.push(["utm_content", utm.content]);
  // Keep {macros} readable for the ad platforms instead of percent-encoding the braces.
  return entries.map(([key, value]) => `${key}=${encodeURIComponent(value).replaceAll("%7B", "{").replaceAll("%7D", "}")}`).join("&");
}

export function taggedUrl(landingPageUrl: string, utm: UtmParameters) {
  const separator = landingPageUrl.includes("?") ? "&" : "?";
  return `${landingPageUrl}${separator}${utmQuery(utm)}`;
}

/** Graph API params for a paused campaign with a campaign-level (Advantage+) daily budget. */
export function buildMetaCampaignParams(name: string, config: PlanConfiguration, currency: string) {
  const params: Record<string, string | number | object> = {
    name,
    objective: campaignGoals[config.goal].meta,
    status: "PAUSED",
    special_ad_categories: [],
    buying_type: "AUCTION",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    daily_budget: toMinorUnits(config.dailyBudget, currency),
  };
  if (config.startDate) params.start_time = `${config.startDate}T00:00:00`;
  if (config.endDate) params.stop_time = `${config.endDate}T23:59:59`;
  return params;
}

export function buildGoogleBudgetOperation(name: string, config: PlanConfiguration) {
  return {
    create: {
      name: `${name} budget ${config.groupId.slice(-6)}`,
      amountMicros: String(toMicros(Math.round(config.dailyBudget * 100) / 100)),
      deliveryMethod: "STANDARD",
      explicitlyShared: false,
    },
  };
}

export function buildGoogleCampaignOperation(
  name: string,
  config: PlanConfiguration,
  utm: UtmParameters,
  budgetResourceName: string,
) {
  const campaign: Record<string, unknown> = {
    name,
    status: "PAUSED",
    advertisingChannelType: config.googleChannelType,
    campaignBudget: budgetResourceName,
    finalUrlSuffix: utmQuery(utm),
    containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
  };
  if (config.goal === "SALES" || config.goal === "LEADS") campaign.maximizeConversions = {};
  else campaign.manualCpc = {};
  if (config.googleChannelType === "SEARCH") {
    campaign.networkSettings = { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false };
  }
  if (config.startDate) campaign.startDateTime = `${config.startDate} 00:00:00`;
  if (config.endDate) campaign.endDateTime = `${config.endDate} 23:59:59`;
  return { create: campaign };
}
