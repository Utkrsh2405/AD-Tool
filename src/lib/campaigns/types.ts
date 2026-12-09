import type { MetaAdvancedAdSetSpec } from "@/lib/studio/meta-contract";
import type { PmaxAdvancedSpec, SearchCampaignAdvancedSpec, ShoppingAdvancedSpec } from "@/lib/studio/google-contract";

/**
 * Phase 5 shared contract: cross-channel campaign draft spec.
 * All money values are in INR RUPEES (decimal numbers). Platform writers convert
 * (Meta budgets are minor units: rupees * 100; Google uses micros: rupees * 1_000_000).
 */

export interface UtmTemplateSpec {
  /** Tokens: {platform} {campaign_name} {adset_name} {ad_name} {date} */
  source: string;
  medium: string;
  campaign: string;
  content: string;
  term?: string;
}

export interface CreativeSpec {
  /** Our CreativeAsset.id (image or video already uploaded to our storage). */
  assetId: string;
  name?: string;
  primaryText: string;
  headline: string;
  description?: string;
  /** Meta CTA enum, e.g. SHOP_NOW, LEARN_MORE, BUY_NOW, ORDER_NOW, GET_OFFER. */
  cta: string;
  landingUrl: string;
}

export interface AudienceSpec {
  countries: string[]; // ISO-2, default ['IN']
  /** Indian states / regions by name (writers resolve to platform ids). */
  regions?: string[];
  ageMin: number; // 18-65
  ageMax: number;
  genders: "all" | "male" | "female";
  /** Meta Advantage+ audience (broad, AI expansion). Recommended default true. */
  advantagePlusAudience: boolean;
}

export type MetaKind = "SALES_MANUAL" | "ADVANTAGE_PLUS_SHOPPING" | "CATALOG_SALES";

export interface MetaCampaignSpec {
  kind: MetaKind;
  /** Our AdAccount.id (platform META). */
  adAccountId: string;
  budget: { type: "DAILY" | "LIFETIME"; amount: number; level: "CBO" | "ABO" };
  bidStrategy: "LOWEST_COST" | "COST_CAP" | "ROAS_FLOOR";
  bidAmount?: number;
  targetRoas?: number;
  startTime?: string; // ISO
  endTime?: string; // required when budget.type === 'LIFETIME'
  audience: AudienceSpec;
  placements: "AUTOMATIC" | { facebook: boolean; instagram: boolean };
  /** For CATALOG_SALES / ADVANTAGE_PLUS_SHOPPING catalogs: our ProductSet.id (must be pushed to Meta). */
  productSetId?: string;
  creatives: CreativeSpec[];
  pageId?: string;
  instagramActorId?: string;
  pixelId?: string;
  /** Ad Studio options (optional; omitted = old behaviour). */
  advanced?: MetaAdvancedAdSetSpec;
}

export type GoogleKind = "PMAX" | "SHOPPING" | "SEARCH";

export interface GoogleCampaignSpec {
  kind: GoogleKind;
  /** Our AdAccount.id (platform GOOGLE, non-manager). */
  adAccountId: string;
  merchantCenterId?: string;
  budgetDaily: number;
  bidding: "MAXIMIZE_CONVERSION_VALUE" | "TARGET_ROAS" | "MAXIMIZE_CONVERSIONS" | "TARGET_CPA" | "MANUAL_CPC";
  targetRoas?: number;
  targetCpa?: number;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;
  /** Geo target constant ids, default India = 2356. */
  geoTargetIds: string[];
  languageIds: string[]; // default English 1000, Hindi 1023
  /** PMax / Shopping: restrict to products carrying this custom label (from Phase 4 product sets). */
  customLabel?: { slot: "custom_label_0" | "custom_label_1" | "custom_label_2" | "custom_label_3" | "custom_label_4"; value: string };
  shoppingPriority?: 0 | 1 | 2;
  pmax?: {
    assetGroupName: string;
    businessName: string;
    finalUrl: string;
    headlines: string[]; // 3-15, <=30 chars
    longHeadlines: string[]; // 1-5, <=90
    descriptions: string[]; // 2-5, <=90 (first <=60)
    imageAssetIds: string[]; // our CreativeAsset ids (landscape+square)
    logoAssetId?: string;
    youtubeVideoIds?: string[];
    cta?: string;
  };
  search?: {
    finalUrl: string;
    keywords: { text: string; match: "BROAD" | "PHRASE" | "EXACT" }[];
    negativeKeywords?: string[];
    headlines: string[]; // 3-15, <=30
    descriptions: string[]; // 2-4, <=90
  };
  /** Ad Studio: full search campaign (keyword groups, assets, targeting). Takes precedence over `search` when present. */
  searchAdvanced?: SearchCampaignAdvancedSpec;
  pmaxAdvanced?: PmaxAdvancedSpec;
  shoppingAdvanced?: ShoppingAdvancedSpec;
}

export interface CampaignDraftSpec {
  name: string;
  template?: string;
  utm: UtmTemplateSpec;
  /** Safety default true: everything is created PAUSED and the user switches it on. */
  startPaused: boolean;
  meta?: MetaCampaignSpec;
  google?: GoogleCampaignSpec;
}

export interface PublishResult {
  platform: "META" | "GOOGLE";
  ok: boolean;
  /** Every platform object we created, so a failed publish can be cleaned up. */
  created: { campaignId?: string; adSetIds: string[]; adIds: string[]; other?: Record<string, string[]> };
  error?: string;
}

export type EntityLevel = "CAMPAIGN" | "ADSET";
export interface EntityChange {
  status?: "ACTIVE" | "PAUSED";
  /** INR rupees. For lifetime budgets the lifetime amount. */
  dailyBudget?: number;
  lifetimeBudget?: number;
  bidAmount?: number;
  targetRoas?: number;
}
