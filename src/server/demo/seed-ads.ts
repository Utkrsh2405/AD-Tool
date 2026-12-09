import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { upsertConnection } from "@/server/connections/store";
import { loadCategoryClassifier } from "@/server/spend-category";
import type { CampaignSpec } from "./generators-ads";
import type { InsightRow } from "./generators-insights";
import { dayList } from "./generators-core";
import { DEMO_EXTERNAL_PREFIX } from "./guard";

export interface AdsSeed {
  metaConnectionId: string;
  googleConnectionId: string;
  metaCatalogId: string;
  googleCatalogId: string;
  adAccountIds: string[];
}

const CHUNK = 1000;
const E = DEMO_EXTERNAL_PREFIX;


/** Meta + Google connections, ad accounts, catalogs, campaigns, ad sets, ads, creatives and daily insights. */
export async function seedAds(orgId: string, userId: string, specs: CampaignSpec[], insights: InsightRow[], today: string, nDays: number): Promise<AdsSeed> {
  const tag = orgId.slice(-6);
  const meta = await upsertConnection({
    orgId, platform: "META", externalId: `${E}meta-business`, displayName: "Meta - Demo Business (demo)", accessToken: "demo-not-a-real-token",
    scopes: ["ads_read", "ads_management"], config: { demo: true }, connectedById: userId,
  });
  const google = await upsertConnection({
    orgId, platform: "GOOGLE", externalId: `${E}google-user`, displayName: "Google Ads - Demo (demo)", accessToken: "demo-not-a-real-token",
    scopes: ["adwords"], config: { demo: true }, connectedById: userId,
  });
  const metaAcc = await db.adAccount.create({
    data: { orgId, connectionId: meta.id, platform: "META", externalId: `act_demo_${tag}`, name: "Demo Store - Meta Ads", currency: "INR", timezone: "Asia/Kolkata", isPrimary: true, pixelId: "demo-pixel-1001", pageId: "demo-page-1001" },
  });
  const googleAcc = await db.adAccount.create({
    data: { orgId, connectionId: google.id, platform: "GOOGLE", externalId: `demo-${tag}-google`, name: "Demo Store - Google Ads", currency: "INR", timezone: "Asia/Kolkata", isPrimary: true, merchantCenterId: "demo-mc-5550001" },
  });
  const metaCat = await db.catalog.create({
    data: { connectionId: meta.id, platform: "META", externalId: `${E}meta-catalog-${tag}`, name: "Demo Store Catalog", isPrimary: true, config: { metaStrategy: "retailer_id" }, lastItemSyncAt: new Date() },
  });
  const googleCat = await db.catalog.create({
    data: { connectionId: google.id, platform: "GOOGLE", externalId: `${E}merchant-center-${tag}`, name: "Demo Merchant Center", isPrimary: true, config: { googleDataSource: "accounts/demo/dataSources/1", languageCode: "en", feedLabel: "IN" }, lastItemSyncAt: new Date() },
  });

  const classify = await loadCategoryClassifier(orgId);
  const days = dayList(today, nDays);
  const accOf = (p: "META" | "GOOGLE") => (p === "META" ? metaAcc.id : googleAcc.id);
  const campaignIds = new Map<string, string>();
  const adSetIds = new Map<string, string>();
  const creativeIds = new Map<string, string>();

  await db.campaign.createMany({
    data: specs.map((c) => {
      const id = randomUUID();
      campaignIds.set(c.extId, id);
      return {
        id, adAccountId: accOf(c.platform), platform: c.platform, externalId: c.extId, name: c.name, objective: c.objective, channelType: c.channelType,
        status: c.status, budgetType: "DAILY", budget: c.budget, budgetLevel: c.budgetLevel, bidStrategy: c.bidStrategy, targetRoas: c.targetRoas,
        startTime: new Date(`${days[c.from]}T00:00:00Z`), spendCategory: classify(c.name, c.platform), categorySource: "AUTO_NAME_RULE" as const, updatedAtPlatform: new Date(),
      };
    }),
  });
  await db.adSet.createMany({
    data: specs.flatMap((c) => c.adSets.map((s) => {
      const id = randomUUID();
      adSetIds.set(s.extId, id);
      return { id, campaignId: campaignIds.get(c.extId) as string, externalId: s.extId, name: s.name, status: c.status === "PAUSED" ? ("PAUSED" as const) : s.status, budget: s.budget, optimizationGoal: s.optimizationGoal };
    })),
  });
  const ads = specs.flatMap((c) => c.adSets.flatMap((s) => s.ads.map((a) => ({ c, s, a }))));
  await db.adCreative.createMany({
    data: ads.map(({ c, a }, i) => {
      const id = randomUUID();
      creativeIds.set(a.creativeExtId, id);
      return {
        id, adAccountId: accOf(c.platform), externalId: a.creativeExtId, name: a.name, kind: a.kind,
        thumbnailUrl: `https://picsum.photos/seed/demo-ad-${i}/400/500`, primaryText: a.primaryText, headline: a.headline, cta: a.cta, landingUrl: a.landing,
      };
    }),
  });
  await db.ad.createMany({
    data: ads.map(({ c, s, a }) => ({
      adSetId: adSetIds.get(s.extId) as string, externalId: a.extId, name: a.name, status: c.status === "PAUSED" ? ("PAUSED" as const) : ("ACTIVE" as const), creativeId: creativeIds.get(a.creativeExtId),
    })),
  });

  for (let i = 0; i < insights.length; i += CHUNK) {
    await db.insightDaily.createMany({
      data: insights.slice(i, i + CHUNK).map((r) => ({
        orgId, platform: r.platform, adAccountId: accOf(r.platform), level: r.level, entityExtId: r.entityExtId, campaignExtId: r.campaignExtId,
        creativeExtId: r.creativeExtId, productExtId: r.productExtId, date: new Date(`${r.day}T00:00:00Z`), spend: r.spend, spendInrGst: Math.round(r.spend * 118) / 100,
        impressions: BigInt(r.impressions), reach: BigInt(r.reach), clicks: BigInt(r.clicks), linkClicks: BigInt(r.linkClicks), purchases: r.purchases,
        purchaseValue: r.purchaseValue, addToCart: r.addToCart, initiateCheckout: r.initiateCheckout, videoViews3s: BigInt(r.videoViews3s), frequency: r.frequency,
      })),
    });
  }
  return { metaConnectionId: meta.id, googleConnectionId: google.id, metaCatalogId: metaCat.id, googleCatalogId: googleCat.id, adAccountIds: [metaAcc.id, googleAcc.id] };
}
