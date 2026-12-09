/**
 * Pure builders for GoogleAdsService.Mutate operations (REST JSON, camelCase).
 * No network, no DB: everything is unit-tested in write.test.ts.
 * Temporary resource names use negative ids and are only valid inside one request.
 * Money: rupees -> micros through toMicros (explicit and tested elsewhere).
 */
import type { GoogleCampaignSpec } from "@/lib/campaigns/types";
import { toMicros } from "@/lib/campaigns/money";
import { buildAdvancedSearchOperations } from "./studio/search-builder";

export type MutateOp = Record<string, unknown>;

export interface ImageInput {
  id: string;
  name: string;
  /** Base64 image bytes (only for images not yet uploaded to Google). */
  dataBase64?: string;
  width?: number;
  height?: number;
  /** Already uploaded to Google: link instead of creating. */
  googleAssetResource?: string | null;
}

export interface BuildArgs {
  customerId: string;
  draftId: string;
  name: string;
  spec: GoogleCampaignSpec;
  startPaused: boolean;
  /** "utm_source=...&utm_medium=..." applied as campaign final_url_suffix. */
  finalUrlSuffix: string;
  images?: ImageInput[];
  logo?: ImageInput;
}

export interface BuildResult {
  operations: MutateOp[];
  /** Operation indexes, for reading ids out of the response. */
  index: { budget: number; campaign: number; assetGroup?: number; adGroup?: number; imageAssets: { assetId: string; index: number }[] };
  resourceNames: { budget: string; campaign: string; assetGroup?: string; adGroup?: string };
}

const digitsOnly = (s: string) => s.replace(/\D/g, "");
export const TEMP = { budget: -1, campaign: -2, assetGroup: -3, adGroup: -4, listingRoot: -5, listingChild: -6, listingOther: -7, assetBase: -100 } as const;
export const INDIA_GEO = "2356";
const CUSTOM_INDEX: Record<string, string> = {
  custom_label_0: "INDEX0", custom_label_1: "INDEX1", custom_label_2: "INDEX2", custom_label_3: "INDEX3", custom_label_4: "INDEX4",
};
const GOOGLE_CTAS = new Set([
  "LEARN_MORE", "GET_QUOTE", "APPLY_NOW", "SIGN_UP", "CONTACT_US", "SUBSCRIBE", "DOWNLOAD", "BOOK_NOW", "SHOP_NOW",
  "BUY_NOW", "DONATE_NOW", "ORDER_NOW", "PLAY_NOW", "SEE_MORE", "START_NOW", "VISIT_SITE", "WATCH_NOW",
]);

export const rn = (cid: string, kind: string, id: string | number) => `customers/${digitsOnly(cid)}/${kind}/${id}`;
const status = (paused: boolean) => (paused ? "PAUSED" : "ENABLED");
const micros = (rupees: number) => String(toMicros(rupees));

function dateTime(d: string | undefined, end: boolean): string | undefined {
  return d ? `${d} ${end ? "23:59:59" : "00:00:00"}` : undefined;
}

function budgetOp(a: BuildArgs): MutateOp {
  return {
    campaignBudgetOperation: {
      create: {
        resourceName: rn(a.customerId, "campaignBudgets", TEMP.budget),
        name: `${a.name} budget ${a.draftId}`.slice(0, 250),
        amountMicros: micros(a.spec.budgetDaily),
        deliveryMethod: "STANDARD",
        explicitlyShared: false,
      },
    },
  };
}

/** Bidding fields for the Campaign object. Throws on combos we refuse to guess. */
export function biddingFields(spec: GoogleCampaignSpec): Record<string, unknown> {
  switch (spec.bidding) {
    case "MAXIMIZE_CONVERSION_VALUE":
      return { maximizeConversionValue: spec.targetRoas ? { targetRoas: spec.targetRoas } : {} };
    case "TARGET_ROAS":
      if (!spec.targetRoas) throw new Error("Target ROAS needs a value.");
      return spec.kind === "PMAX"
        ? { maximizeConversionValue: { targetRoas: spec.targetRoas } }
        : { targetRoas: { targetRoas: spec.targetRoas } };
    case "MAXIMIZE_CONVERSIONS":
      return { maximizeConversions: {} };
    case "TARGET_CPA":
      if (!spec.targetCpa) throw new Error("Target CPA needs a value.");
      return spec.kind === "PMAX"
        ? { maximizeConversions: { targetCpaMicros: micros(spec.targetCpa) } }
        : { targetCpa: { targetCpaMicros: micros(spec.targetCpa) } };
    case "MANUAL_CPC":
      if (spec.kind === "PMAX") throw new Error("Performance Max cannot use manual bids.");
      return { manualCpc: { enhancedCpcEnabled: false } };
  }
}

/** Manual-bid fallback: 5% of the daily budget, at least Rs 1 (spec carries no bid field). */
export const defaultCpcBid = (budgetDaily: number) => Math.max(1, Math.round(budgetDaily * 0.05 * 100) / 100);

function campaignOp(a: BuildArgs, channel: string, extra: Record<string, unknown>): MutateOp {
  const { spec } = a;
  return {
    campaignOperation: {
      create: {
        resourceName: rn(a.customerId, "campaigns", TEMP.campaign),
        name: a.name,
        status: status(a.startPaused),
        advertisingChannelType: channel,
        campaignBudget: rn(a.customerId, "campaignBudgets", TEMP.budget),
        containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
        startDateTime: dateTime(spec.startDate, false),
        endDateTime: dateTime(spec.endDate, true),
        finalUrlSuffix: a.finalUrlSuffix || undefined,
        ...biddingFields(spec),
        ...extra,
      },
    },
  };
}

/** Geo + language targeting (default India / English+Hindi). */
export function targetingOps(a: BuildArgs): MutateOp[] {
  const campaign = rn(a.customerId, "campaigns", TEMP.campaign);
  const geos = a.spec.geoTargetIds.length ? a.spec.geoTargetIds : [INDIA_GEO];
  const langs = a.spec.languageIds.length ? a.spec.languageIds : ["1000", "1023"];
  return [
    ...geos.map((g) => ({ campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: `geoTargetConstants/${digitsOnly(g)}` } } } })),
    ...langs.map((l) => ({ campaignCriterionOperation: { create: { campaign, language: { languageConstant: `languageConstants/${digitsOnly(l)}` } } } })),
  ];
}

function shoppingSetting(spec: GoogleCampaignSpec, withPriority: boolean): Record<string, unknown> {
  return {
    shoppingSetting: {
      merchantId: digitsOnly(spec.merchantCenterId ?? ""),
      feedLabel: "IN",
      ...(withPriority ? { campaignPriority: spec.shoppingPriority ?? 0, enableLocal: false } : {}),
    },
  };
}

function finish(a: BuildArgs, operations: MutateOp[], index: Omit<BuildResult["index"], "imageAssets"> & { imageAssets?: BuildResult["index"]["imageAssets"] }, extra: Partial<BuildResult["resourceNames"]> = {}): BuildResult {
  return {
    operations,
    index: { ...index, imageAssets: index.imageAssets ?? [] },
    resourceNames: { budget: rn(a.customerId, "campaignBudgets", TEMP.budget), campaign: rn(a.customerId, "campaigns", TEMP.campaign), ...extra },
  };
}

/** Performance Max: budget, campaign, targeting, asset group, assets, optional listing group filter. */
export function buildPmaxMutateOperations(a: BuildArgs): BuildResult {
  const p = a.spec.pmax;
  if (!p) throw new Error("Performance Max details are missing.");
  const cid = a.customerId;
  const ops: MutateOp[] = [budgetOp(a)];
  const retail = Boolean(a.spec.merchantCenterId);
  ops.push(campaignOp(a, "PERFORMANCE_MAX", { urlExpansionOptOut: true, ...(retail ? shoppingSetting(a.spec, false) : {}) }));
  const campaignIdx = 1;
  ops.push(...targetingOps(a));

  const agName = rn(cid, "assetGroups", TEMP.assetGroup);
  const assetGroupIdx = ops.length;
  ops.push({
    assetGroupOperation: {
      create: { resourceName: agName, name: p.assetGroupName, campaign: rn(cid, "campaigns", TEMP.campaign), finalUrls: [p.finalUrl], status: status(a.startPaused) },
    },
  });

  let tmp: number = TEMP.assetBase;
  const link = (fieldType: string, asset: string) =>
    ops.push({ assetGroupAssetOperation: { create: { assetGroup: agName, asset, fieldType } } });
  const textAsset = (fieldType: string, text: string) => {
    const resourceName = rn(cid, "assets", tmp--);
    ops.push({ assetOperation: { create: { resourceName, textAsset: { text } } } });
    link(fieldType, resourceName);
  };
  [...new Set(p.headlines)].forEach((t) => textAsset("HEADLINE", t));
  [...new Set(p.longHeadlines)].forEach((t) => textAsset("LONG_HEADLINE", t));
  [...new Set(p.descriptions)].forEach((t) => textAsset("DESCRIPTION", t));
  textAsset("BUSINESS_NAME", p.businessName);

  const imageAssets: { assetId: string; index: number }[] = [];
  const imageAsset = (img: ImageInput, fieldType: string) => {
    if (img.googleAssetResource) return link(fieldType, img.googleAssetResource);
    if (!img.dataBase64) throw new Error(`Image ${img.name} has no data.`);
    const resourceName = rn(cid, "assets", tmp--);
    imageAssets.push({ assetId: img.id, index: ops.length });
    ops.push({ assetOperation: { create: { resourceName, name: `${img.name} ${img.id}`.slice(0, 120), type: "IMAGE", imageAsset: { data: img.dataBase64 } } } });
    link(fieldType, resourceName);
  };
  (a.images ?? []).forEach((img) => {
    const t = imageFieldType(img.width, img.height);
    if (!t) throw new Error(`Image ${img.name} must be 1.91:1, square or 4:5.`);
    imageAsset(img, t);
  });
  if (a.logo) imageAsset(a.logo, "LOGO");
  (p.youtubeVideoIds ?? []).forEach((v) => {
    const resourceName = rn(cid, "assets", tmp--);
    ops.push({ assetOperation: { create: { resourceName, name: `YouTube ${v}`, youtubeVideoAsset: { youtubeVideoId: v } } } });
    link("YOUTUBE_VIDEO", resourceName);
  });
  if (p.cta && GOOGLE_CTAS.has(p.cta)) {
    const resourceName = rn(cid, "assets", tmp--);
    ops.push({ assetOperation: { create: { resourceName, callToActionAsset: { callToAction: p.cta } } } });
    link("CALL_TO_ACTION_SELECTION", resourceName);
  }
  if (retail) ops.push(...pmaxListingGroup(a, agName));
  return finish(a, ops, { budget: 0, campaign: campaignIdx, assetGroup: assetGroupIdx, imageAssets }, { assetGroup: agName });
}

/** Aspect ratio -> PMax image field type. */
export function imageFieldType(w?: number, h?: number): string | null {
  if (!w || !h) return null;
  const r = w / h;
  if (r >= 1.8 && r <= 2.0) return "MARKETING_IMAGE";
  if (r >= 0.97 && r <= 1.03) return "SQUARE_MARKETING_IMAGE";
  if (r >= 0.76 && r <= 0.84) return "PORTRAIT_MARKETING_IMAGE";
  return null;
}

/** Retail PMax listing tree: whole feed, or only products carrying the custom label. */
function pmaxListingGroup(a: BuildArgs, assetGroup: string): MutateOp[] {
  const f = (id: number) => rn(a.customerId, "assetGroupListingGroupFilters", `${TEMP.assetGroup}~${id}`);
  const label = a.spec.customLabel;
  if (!label) return [{ assetGroupListingGroupFilterOperation: { create: { resourceName: f(TEMP.listingRoot), assetGroup, type: "UNIT_INCLUDED", vertical: "SHOPPING" } } }];
  const index = CUSTOM_INDEX[label.slot];
  const mk = (id: number, type: string, caseValue?: unknown) => ({
    assetGroupListingGroupFilterOperation: {
      create: { resourceName: f(id), assetGroup, type, vertical: "SHOPPING", ...(id === TEMP.listingRoot ? {} : { parentListingGroupFilter: f(TEMP.listingRoot), caseValue }) },
    },
  });
  return [
    mk(TEMP.listingRoot, "SUBDIVISION"),
    mk(TEMP.listingChild, "UNIT_INCLUDED", { productCustomAttribute: { index, value: label.value } }),
    mk(TEMP.listingOther, "UNIT_EXCLUDED", { productCustomAttribute: { index } }),
  ];
}

/** Standard Shopping: campaign (priority, merchant), ad group, product ad, listing group. */
export function buildShoppingMutateOperations(a: BuildArgs): BuildResult {
  if (!a.spec.merchantCenterId) throw new Error("Shopping campaigns need a linked Merchant Center account.");
  const cid = a.customerId;
  const ops: MutateOp[] = [budgetOp(a)];
  ops.push(campaignOp(a, "SHOPPING", { ...shoppingSetting(a.spec, true), networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false } }));
  ops.push(...targetingOps(a));
  const adGroup = rn(cid, "adGroups", TEMP.adGroup);
  const adGroupIdx = ops.length;
  const smart = a.spec.bidding !== "MANUAL_CPC";
  const bid = micros(defaultCpcBid(a.spec.budgetDaily));
  ops.push({ adGroupOperation: { create: { resourceName: adGroup, name: `${a.name} ad group`, campaign: rn(cid, "campaigns", TEMP.campaign), type: "SHOPPING_PRODUCT_ADS", status: status(a.startPaused), ...(smart ? {} : { cpcBidMicros: bid }) } } });
  ops.push({ adGroupAdOperation: { create: { adGroup, status: status(a.startPaused), ad: { shoppingProductAd: {} } } } });
  const crit = (id: number) => rn(cid, "adGroupCriteria", `${TEMP.adGroup}~${id}`);
  const label = a.spec.customLabel;
  const unit = (id: number, extra: Record<string, unknown>, listing: Record<string, unknown>) => ({
    adGroupCriterionOperation: { create: { resourceName: crit(id), adGroup, status: "ENABLED", listingGroup: listing, ...(smart ? {} : { cpcBidMicros: bid }), ...extra } },
  });
  if (!label) ops.push(unit(TEMP.listingRoot, {}, { type: "UNIT" }));
  else {
    const index = CUSTOM_INDEX[label.slot];
    ops.push({ adGroupCriterionOperation: { create: { resourceName: crit(TEMP.listingRoot), adGroup, status: "ENABLED", listingGroup: { type: "SUBDIVISION" } } } });
    ops.push(unit(TEMP.listingChild, {}, { type: "UNIT", parentAdGroupCriterion: crit(TEMP.listingRoot), caseValue: { productCustomAttribute: { index, value: label.value } } }));
    ops.push(unit(TEMP.listingOther, { negative: true }, { type: "UNIT", parentAdGroupCriterion: crit(TEMP.listingRoot), caseValue: { productCustomAttribute: { index } } }));
  }
  return finish(a, ops, { budget: 0, campaign: 1, adGroup: adGroupIdx }, { adGroup });
}

/** Search: campaign (Google Search only), ad group, keywords, negatives, one responsive search ad. */
export function buildSearchMutateOperations(a: BuildArgs): BuildResult {
  // Ad Studio: the advanced spec takes precedence and builds the complete campaign.
  if (a.spec.searchAdvanced) {
    return buildAdvancedSearchOperations({ customerId: a.customerId, draftId: a.draftId, name: a.name, spec: a.spec.searchAdvanced, startPaused: a.startPaused, finalUrlSuffix: a.finalUrlSuffix });
  }
  const s = a.spec.search;
  if (!s) throw new Error("Search details are missing.");
  const cid = a.customerId;
  const ops: MutateOp[] = [budgetOp(a)];
  ops.push(campaignOp(a, "SEARCH", { networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false } }));
  ops.push(...targetingOps(a));
  const campaign = rn(cid, "campaigns", TEMP.campaign);
  (s.negativeKeywords ?? []).forEach((text) =>
    ops.push({ campaignCriterionOperation: { create: { campaign, negative: true, keyword: { text, matchType: "BROAD" } } } }),
  );
  const adGroup = rn(cid, "adGroups", TEMP.adGroup);
  const adGroupIdx = ops.length;
  const manual = a.spec.bidding === "MANUAL_CPC";
  ops.push({ adGroupOperation: { create: { resourceName: adGroup, name: `${a.name} ad group`, campaign, type: "SEARCH_STANDARD", status: status(a.startPaused), ...(manual ? { cpcBidMicros: micros(defaultCpcBid(a.spec.budgetDaily)) } : {}) } } });
  s.keywords.forEach((k) =>
    ops.push({ adGroupCriterionOperation: { create: { adGroup, status: "ENABLED", keyword: { text: k.text, matchType: k.match } } } }),
  );
  ops.push({
    adGroupAdOperation: {
      create: {
        adGroup,
        status: status(a.startPaused),
        ad: { finalUrls: [s.finalUrl], responsiveSearchAd: { headlines: s.headlines.map((text) => ({ text })), descriptions: s.descriptions.map((text) => ({ text })) } },
      },
    },
  });
  return finish(a, ops, { budget: 0, campaign: 1, adGroup: adGroupIdx }, { adGroup });
}
