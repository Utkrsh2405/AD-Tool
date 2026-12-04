import { AdEntityLevel, Platform } from "@prisma/client";
import { z } from "zod";
import { getAccessToken } from "@/lib/integrations/token";
import { prisma } from "@/lib/prisma";

const accessibleCustomersSchema = z.object({
  resourceNames: z.array(z.string()).default([]),
});

const googleCampaignRowSchema = z.object({
  customer: z.object({
    id: z.string(),
    descriptiveName: z.string().optional(),
    currencyCode: z.string().optional(),
    timeZone: z.string().optional(),
  }),
  campaign: z.object({
    id: z.string(),
    name: z.string(),
    status: z.string().optional(),
  }),
  segments: z.object({ date: z.string() }),
  metrics: z.object({
    costMicros: z.string().default("0"),
    impressions: z.string().default("0"),
    clicks: z.string().default("0"),
    conversions: z.union([z.string(), z.number()]).default("0"),
    conversionsValue: z.union([z.string(), z.number()]).default("0"),
  }),
});

const searchChunkSchema = z.object({
  results: z.array(googleCampaignRowSchema).default([]),
});

const customerChunkSchema = z.object({
  results: z.array(
    z.object({
      customer: z.object({
        id: z.string(),
        descriptiveName: z.string().optional(),
        currencyCode: z.string().optional(),
        timeZone: z.string().optional(),
      }),
    }),
  ).default([]),
});

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

function toDecimalFromMicros(micros: string) {
  const value = BigInt(micros);
  const whole = value / 1_000_000n;
  const fraction = (value % 1_000_000n).toString().padStart(6, "0");
  return `${whole}.${fraction}`;
}

function customerId(resourceName: string) {
  const match = /^customers\/(\d+)$/.exec(resourceName);
  if (!match) throw new Error("Google Ads returned an invalid customer resource.");
  return match[1];
}

async function googleAdsRequest(
  path: string,
  token: string,
  body?: unknown,
) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "developer-token": requiredEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
    "content-type": "application/json",
  };
  const managerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replaceAll("-", "");
  if (managerId) headers["login-customer-id"] = managerId;

  const response = await fetch(
    `https://googleads.googleapis.com/v20/${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    },
  );
  if (response.status === 429 || response.status === 503) {
    throw new Error("Google Ads API is rate-limited or unavailable; retry the sync job.");
  }
  if (!response.ok) throw new Error(`Google Ads API request failed (${response.status}).`);
  return response.json() as Promise<unknown>;
}

async function runCampaignSearch(token: string, customer: string, query: string) {
  const result = await googleAdsRequest(
    `customers/${customer}/googleAds:searchStream`,
    token,
    { query },
  );
  const chunks = z.array(searchChunkSchema).parse(result);
  return chunks.flatMap((chunk) => chunk.results);
}

async function runCustomerSearch(token: string, customer: string) {
  const result = await googleAdsRequest(
    `customers/${customer}/googleAds:searchStream`,
    token,
    {
      query:
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer",
    },
  );
  const chunks = z.array(customerChunkSchema).parse(result);
  return chunks.flatMap((chunk) => chunk.results);
}

async function upsertAccount(
  integrationId: string,
  workspaceId: string,
  customer: z.infer<typeof googleCampaignRowSchema>["customer"],
) {
  return prisma.adAccount.upsert({
    where: {
      workspaceId_platform_externalId: {
        workspaceId,
        platform: Platform.GOOGLE_ADS,
        externalId: customer.id,
      },
    },
    create: {
      workspaceId,
      integrationId,
      platform: Platform.GOOGLE_ADS,
      externalId: customer.id,
      name: customer.descriptiveName,
      currency: customer.currencyCode,
      timezone: customer.timeZone,
    },
    update: {
      integrationId,
      name: customer.descriptiveName,
      currency: customer.currencyCode,
      timezone: customer.timeZone,
    },
  });
}

async function syncCustomer(
  token: string,
  integrationId: string,
  workspaceId: string,
  id: string,
  fullReconciliation: boolean,
) {
  const customerRows = await runCustomerSearch(token, id);
  const customer = customerRows[0]?.customer;
  if (!customer) return 0;
  const account = await upsertAccount(integrationId, workspaceId, customer);

  const campaignRows = await runCampaignSearch(
    token,
    id,
    `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone,
      campaign.id, campaign.name, campaign.status, segments.date,
      metrics.cost_micros, metrics.impressions, metrics.clicks,
      metrics.conversions, metrics.conversions_value
     FROM campaign
     WHERE segments.date DURING ${fullReconciliation ? "LAST_30_DAYS" : "LAST_7_DAYS"}`,
  );

  for (const row of campaignRows) {
    await prisma.adCampaign.upsert({
      where: {
        adAccountId_externalId: {
          adAccountId: account.id,
          externalId: row.campaign.id,
        },
      },
      create: {
        workspaceId,
        adAccountId: account.id,
        platform: Platform.GOOGLE_ADS,
        externalId: row.campaign.id,
        name: row.campaign.name,
        status: row.campaign.status,
      },
      update: {
        name: row.campaign.name,
        status: row.campaign.status,
      },
    });

    const date = new Date(`${row.segments.date}T00:00:00.000Z`);
    await prisma.adInsight.upsert({
      where: {
        workspaceId_platform_entityLevel_entityExternalId_date_attributionWindow: {
          workspaceId,
          platform: Platform.GOOGLE_ADS,
          entityLevel: AdEntityLevel.CAMPAIGN,
          entityExternalId: row.campaign.id,
          date,
          attributionWindow: "provider_default",
        },
      },
      create: {
        workspaceId,
        platform: Platform.GOOGLE_ADS,
        accountExternalId: customer.id,
        entityLevel: AdEntityLevel.CAMPAIGN,
        entityExternalId: row.campaign.id,
        entityName: row.campaign.name,
        date,
        spend: toDecimalFromMicros(row.metrics.costMicros),
        impressions: BigInt(row.metrics.impressions),
        clicks: BigInt(row.metrics.clicks),
        conversions: String(row.metrics.conversions),
        conversionValue: String(row.metrics.conversionsValue),
        currency: customer.currencyCode,
        attributionWindow: "provider_default",
      },
      update: {
        entityName: row.campaign.name,
        spend: toDecimalFromMicros(row.metrics.costMicros),
        impressions: BigInt(row.metrics.impressions),
        clicks: BigInt(row.metrics.clicks),
        conversions: String(row.metrics.conversions),
        conversionValue: String(row.metrics.conversionsValue),
        currency: customer.currencyCode,
      },
    });
  }
  return campaignRows.length;
}

export async function syncGoogleAds(integrationId: string, resource: string) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
    select: { id: true, workspaceId: true, platform: true },
  });
  if (!integration || integration.platform !== Platform.GOOGLE_ADS) {
    throw new Error("Google Ads integration is missing.");
  }

  const token = await getAccessToken(integration.id);
  const accessible = accessibleCustomersSchema.parse(
    await googleAdsRequest("customers:listAccessibleCustomers", token),
  );
  const ids = [...new Set(accessible.resourceNames.map(customerId))];
  let written = 0;
  if (!["all", "insights", "reconcile"].includes(resource)) {
    throw new Error(`Unsupported Google Ads sync resource: ${resource}`);
  }
  for (const id of ids) {
    written += await syncCustomer(
      token,
      integration.id,
      integration.workspaceId,
      id,
      resource === "reconcile",
    );
  }
  return written;
}
