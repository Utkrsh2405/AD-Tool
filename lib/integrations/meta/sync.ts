import { AdEntityLevel, Platform } from "@prisma/client";
import { z } from "zod";
import { getAccessToken } from "@/lib/integrations/token";
import { prisma } from "@/lib/prisma";

const connectionSchema = z.object({
  data: z.array(z.record(z.string(), z.unknown())),
  paging: z
    .object({
      cursors: z.object({ after: z.string().optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});

const accountSchema = z.object({
  id: z.string(),
  account_id: z.string().optional(),
  name: z.string().optional(),
  currency: z.string().optional(),
  timezone_name: z.string().optional(),
});

const campaignSchema = z.object({
  id: z.string(),
  name: z.string(),
  objective: z.string().optional(),
  status: z.string().optional(),
  buying_type: z.string().optional(),
  daily_budget: z.string().optional(),
  lifetime_budget: z.string().optional(),
  bid_strategy: z.string().optional(),
  start_time: z.string().optional(),
  stop_time: z.string().optional(),
});

const insightSchema = z.object({
  campaign_id: z.string(),
  campaign_name: z.string().optional(),
  date_start: z.string(),
  spend: z.string().default("0"),
  impressions: z.string().default("0"),
  clicks: z.string().default("0"),
  actions: z.array(z.object({ action_type: z.string(), value: z.string() })).default([]),
  action_values: z
    .array(z.object({ action_type: z.string(), value: z.string() }))
    .default([]),
  ctr: z.string().optional(),
  cpc: z.string().optional(),
  cpm: z.string().optional(),
});

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

async function graphRequest<T>(
  path: string,
  token: string,
  query: URLSearchParams,
  schema: z.ZodType<T>,
) {
  const apiVersion = requiredEnv("META_API_VERSION");
  const url = new URL(`https://graph.facebook.com/${apiVersion}/${path}`);
  url.search = query.toString();
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25_000),
  });
  if (response.status === 429) {
    throw new Error("Meta API rate limit reached; retry the sync job.");
  }
  if (!response.ok) throw new Error(`Meta API request failed (${response.status}).`);
  const body: unknown = await response.json();
  return schema.parse(body);
}

async function fetchConnection<T>(
  path: string,
  token: string,
  fields: string,
  itemSchema: z.ZodType<T>,
  extras: Record<string, string> = {},
) {
  const results: T[] = [];
  let after: string | undefined;

  do {
    const query = new URLSearchParams({
      fields,
      limit: "100",
      ...extras,
    });
    if (after) query.set("after", after);
    const page = await graphRequest(path, token, query, connectionSchema);
    results.push(...page.data.map((item) => itemSchema.parse(item)));
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
  } while (after);

  return results;
}

async function ensureAdAccount(
  workspaceId: string,
  integrationId: string,
  account: z.infer<typeof accountSchema>,
) {
  const externalId = account.account_id ?? account.id.replace(/^act_/, "");
  return prisma.adAccount.upsert({
    where: {
      workspaceId_platform_externalId: {
        workspaceId,
        platform: Platform.META,
        externalId,
      },
    },
    create: {
      workspaceId,
      integrationId,
      platform: Platform.META,
      externalId,
      name: account.name,
      currency: account.currency,
      timezone: account.timezone_name,
    },
    update: {
      integrationId,
      name: account.name,
      currency: account.currency,
      timezone: account.timezone_name,
    },
  });
}

function actionValue(
  actions: Array<{ action_type: string; value: string }>,
  types: string[],
) {
  const match = types
    .map((type) => actions.find((action) => action.action_type === type))
    .find(Boolean);
  return match?.value ?? "0";
}

async function syncCampaigns(
  account: Awaited<ReturnType<typeof ensureAdAccount>>,
  workspaceId: string,
  token: string,
) {
  const campaigns = await fetchConnection(
    `act_${account.externalId}/campaigns`,
    token,
    "id,name,objective,status,buying_type,daily_budget,lifetime_budget,bid_strategy,start_time,stop_time",
    campaignSchema,
  );
  for (const campaign of campaigns) {
    await prisma.adCampaign.upsert({
      where: {
        adAccountId_externalId: {
          adAccountId: account.id,
          externalId: campaign.id,
        },
      },
      create: {
        workspaceId,
        adAccountId: account.id,
        platform: Platform.META,
        externalId: campaign.id,
        name: campaign.name,
        objective: campaign.objective,
        status: campaign.status,
        buyingType: campaign.buying_type,
        dailyBudget: campaign.daily_budget,
        lifetimeBudget: campaign.lifetime_budget,
        bidStrategy: campaign.bid_strategy,
        startAt: campaign.start_time ? new Date(campaign.start_time) : null,
        endAt: campaign.stop_time ? new Date(campaign.stop_time) : null,
      },
      update: {
        name: campaign.name,
        objective: campaign.objective,
        status: campaign.status,
        buyingType: campaign.buying_type,
        dailyBudget: campaign.daily_budget,
        lifetimeBudget: campaign.lifetime_budget,
        bidStrategy: campaign.bid_strategy,
        startAt: campaign.start_time ? new Date(campaign.start_time) : null,
        endAt: campaign.stop_time ? new Date(campaign.stop_time) : null,
      },
    });
  }
  return campaigns;
}

async function syncCampaignInsights(
  account: Awaited<ReturnType<typeof ensureAdAccount>>,
  workspaceId: string,
  token: string,
  fullReconciliation: boolean,
) {
  const since = new Date(Date.now() - (fullReconciliation ? 30 : 7) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const until = new Date().toISOString().slice(0, 10);
  const insights = await fetchConnection(
    `act_${account.externalId}/insights`,
    token,
    "campaign_id,campaign_name,date_start,spend,impressions,clicks,actions,action_values,ctr,cpc,cpm",
    insightSchema,
    {
      level: "campaign",
      time_increment: "1",
      time_range: JSON.stringify({ since, until }),
    },
  );

  for (const insight of insights) {
    const date = new Date(`${insight.date_start}T00:00:00.000Z`);
    const conversions = actionValue(insight.actions, ["purchase", "omni_purchase"]);
    const conversionValue = actionValue(
      insight.action_values,
      ["purchase", "omni_purchase"],
    );
    await prisma.adInsight.upsert({
      where: {
        workspaceId_platform_entityLevel_entityExternalId_date_attributionWindow: {
          workspaceId,
          platform: Platform.META,
          entityLevel: AdEntityLevel.CAMPAIGN,
          entityExternalId: insight.campaign_id,
          date,
          attributionWindow: "provider_default",
        },
      },
      create: {
        workspaceId,
        platform: Platform.META,
        accountExternalId: account.externalId,
        entityLevel: AdEntityLevel.CAMPAIGN,
        entityExternalId: insight.campaign_id,
        entityName: insight.campaign_name,
        date,
        spend: insight.spend,
        impressions: BigInt(insight.impressions),
        clicks: BigInt(insight.clicks),
        conversions,
        conversionValue,
        ctr: insight.ctr,
        cpc: insight.cpc,
        cpm: insight.cpm,
        currency: account.currency,
        attributionWindow: "provider_default",
      },
      update: {
        entityName: insight.campaign_name,
        spend: insight.spend,
        impressions: BigInt(insight.impressions),
        clicks: BigInt(insight.clicks),
        conversions,
        conversionValue,
        ctr: insight.ctr,
        cpc: insight.cpc,
        cpm: insight.cpm,
        currency: account.currency,
      },
    });
  }
  return insights.length;
}

export async function syncMeta(integrationId: string, resource: string) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
    select: { id: true, workspaceId: true, platform: true },
  });
  if (!integration || integration.platform !== Platform.META) {
    throw new Error("Meta integration is missing.");
  }

  const token = await getAccessToken(integration.id);
  const accounts = await fetchConnection(
    "me/adaccounts",
    token,
    "id,account_id,name,currency,timezone_name",
    accountSchema,
  );
  let written = 0;
  for (const metaAccount of accounts) {
    const account = await ensureAdAccount(
      integration.workspaceId,
      integration.id,
      metaAccount,
    );
    if (resource === "all" || resource === "reconcile") {
      const campaigns = await syncCampaigns(account, integration.workspaceId, token);
      written += campaigns.length;
    }
    if (["all", "insights", "reconcile"].includes(resource)) {
      written += await syncCampaignInsights(
        account,
        integration.workspaceId,
        token,
        resource === "reconcile",
      );
    }
  }
  if (!["all", "insights", "reconcile"].includes(resource)) {
    throw new Error(`Unsupported Meta sync resource: ${resource}`);
  }
  return written;
}
