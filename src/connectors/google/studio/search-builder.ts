/**
 * Pure builder: SearchCampaignAdvancedSpec -> one atomic GoogleAdsService.Mutate operation list.
 * Everything is PAUSED unless startPaused is false. Temporary resource names are negative ids,
 * valid only inside this one request. No network, no DB.
 */
import type { SearchCampaignAdvancedSpec, SearchBidding, AdScheduleWindow } from "@/lib/studio/google-contract";
import { toMicros } from "@/lib/campaigns/money";
import type { BuildResult, MutateOp } from "../write-builders";
import { dedupeKeywords, normalizeKeywordText } from "./helpers";

export interface AdvancedBuildArgs {
  customerId: string;
  draftId: string;
  name: string;
  spec: SearchCampaignAdvancedSpec;
  startPaused: boolean;
  finalUrlSuffix?: string;
}

const digitsOnly = (s: string) => s.replace(/\D/g, "");
const rn = (cid: string, kind: string, id: string | number) => `customers/${digitsOnly(cid)}/${kind}/${id}`;
const micros = (r: number) => String(toMicros(r));
const T = { budget: -1, campaign: -2, adGroup: -10, asset: -1000 } as const;
const DAYS = new Set(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]);

/** Percent adjustment (-100..+900) to Google's multiplier (-100 -> 0 = do not show). */
export const bidModifier = (pct: number): number => Math.round((1 + Math.max(-100, Math.min(900, pct)) / 100) * 100) / 100;

export function searchBiddingFields(b: SearchBidding): Record<string, unknown> {
  switch (b.strategy) {
    case "MAXIMIZE_CONVERSIONS":
      return { maximizeConversions: b.targetCpaInr ? { targetCpaMicros: micros(b.targetCpaInr) } : {} };
    case "MAXIMIZE_CONVERSION_VALUE":
      return { maximizeConversionValue: b.targetRoas ? { targetRoas: b.targetRoas } : {} };
    case "TARGET_CPA":
      if (!b.targetCpaInr) throw new Error("Target CPA needs a value.");
      return { targetCpa: { targetCpaMicros: micros(b.targetCpaInr) } };
    case "TARGET_ROAS":
      if (!b.targetRoas) throw new Error("Target ROAS needs a value.");
      return { targetRoas: { targetRoas: b.targetRoas } };
    case "MAXIMIZE_CLICKS":
      return { targetSpend: b.maxCpcInr ? { cpcBidCeilingMicros: micros(b.maxCpcInr) } : {} };
    case "MANUAL_CPC":
      return { manualCpc: { enhancedCpcEnabled: Boolean(b.enhanced) } };
  }
}

const scheduleOp = (campaign: string, w: AdScheduleWindow): MutateOp => ({
  campaignCriterionOperation: {
    create: {
      campaign,
      adSchedule: { dayOfWeek: w.day, startHour: w.startHour, startMinute: "ZERO", endHour: w.endHour, endMinute: "ZERO" },
      ...(w.bidAdjustmentPct !== undefined && w.bidAdjustmentPct !== 0 ? { bidModifier: bidModifier(w.bidAdjustmentPct) } : {}),
    },
  },
});

export function buildAdvancedSearchOperations(a: AdvancedBuildArgs): BuildResult {
  const s = a.spec;
  const cid = a.customerId;
  if (!Number.isFinite(s.budgetDailyInr) || s.budgetDailyInr <= 0) throw new Error("Daily budget must be above zero.");
  if (!s.groups.length) throw new Error("Add at least one keyword group.");
  const campaign = rn(cid, "campaigns", T.campaign);
  const budget = rn(cid, "campaignBudgets", T.budget);
  const ops: MutateOp[] = [];
  const paused = a.startPaused ? "PAUSED" : "ENABLED";
  const suffix = s.finalUrlSuffix ?? a.finalUrlSuffix;
  const audienceTargeting = (s.audiences ?? []).some((x) => x.mode === "TARGETING");

  ops.push({
    campaignBudgetOperation: {
      create: { resourceName: budget, name: `${a.name} budget ${a.draftId}`.slice(0, 250), amountMicros: micros(s.budgetDailyInr), deliveryMethod: "STANDARD", explicitlyShared: false },
    },
  });
  const campaignIdx = ops.length;
  ops.push({
    campaignOperation: {
      create: {
        resourceName: campaign,
        name: a.name,
        status: paused,
        advertisingChannelType: "SEARCH",
        campaignBudget: budget,
        // Required by Google for new campaigns. AdPilot never runs political ads.
        containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
        networkSettings: {
          targetGoogleSearch: s.network.searchNetwork,
          targetSearchNetwork: s.network.searchPartners,
          targetPartnerSearchNetwork: false,
          targetContentNetwork: s.network.displayNetwork,
        },
        geoTargetTypeSetting: {
          positiveGeoTargetType: s.locations.presence === "PRESENCE" ? "PRESENCE" : "PRESENCE_OR_INTEREST",
          negativeGeoTargetType: "PRESENCE",
        },
        startDateTime: s.startDate ? `${s.startDate} 00:00:00` : undefined,
        endDateTime: s.endDate ? `${s.endDate} 23:59:59` : undefined,
        trackingUrlTemplate: s.trackingTemplate || undefined,
        finalUrlSuffix: suffix || undefined,
        ...(audienceTargeting ? { targetingSetting: { targetRestrictions: [{ targetingDimension: "AUDIENCE", bidOnly: false }] } } : {}),
        ...searchBiddingFields(s.bidding),
      },
    },
  });

  // ----- campaign criteria: geo, language, schedule, devices, audiences, negatives
  const crit = (c: Record<string, unknown>) => ops.push({ campaignCriterionOperation: { create: { campaign, ...c } } });
  const includeIds = s.locations.includeIds.length ? s.locations.includeIds : ["2356"];
  includeIds.forEach((g) => crit({ location: { geoTargetConstant: `geoTargetConstants/${digitsOnly(g)}` } }));
  (s.locations.excludeIds ?? []).forEach((g) => crit({ negative: true, location: { geoTargetConstant: `geoTargetConstants/${digitsOnly(g)}` } }));
  (s.locations.radius ?? []).forEach((r) =>
    crit({ proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(r.lat * 1e6), longitudeInMicroDegrees: Math.round(r.lng * 1e6) }, radius: r.radiusKm, radiusUnits: "KILOMETERS" } }));
  (s.languageIds.length ? s.languageIds : ["1000", "1023"]).forEach((l) => crit({ language: { languageConstant: `languageConstants/${digitsOnly(l)}` } }));
  (s.schedule ?? []).filter((w) => DAYS.has(w.day)).forEach((w) => ops.push(scheduleOp(campaign, w)));
  const dev = (type: string, pct?: number) => { if (pct !== undefined && pct !== 0) crit({ device: { type }, bidModifier: bidModifier(pct) }); };
  dev("MOBILE", s.devices?.mobilePct); dev("DESKTOP", s.devices?.desktopPct); dev("TABLET", s.devices?.tabletPct);
  (s.audiences ?? []).forEach((x) => crit({ userList: { userList: rn(cid, "userLists", digitsOnly(x.userListId)) } }));
  dedupeKeywords((s.negatives?.campaign ?? []).map((n) => ({ text: n.text, matchType: n.matchType }))).keywords
    .forEach((n) => crit({ negative: true, keyword: { text: n.text, matchType: n.matchType } }));
  (s.negatives?.sharedListIds ?? []).forEach((id) =>
    ops.push({ campaignSharedSetOperation: { create: { campaign, sharedSet: rn(cid, "sharedSets", digitsOnly(id)) } } }));

  // ----- ad groups, keywords, RSAs
  const manual = s.bidding.strategy === "MANUAL_CPC";
  const defaultBid = Math.max(1, Math.round(s.budgetDailyInr * 0.05 * 100) / 100);
  const adGroupIndexes: number[] = [];
  const adGroupNames: string[] = [];
  s.groups.forEach((g, gi) => {
    const adGroup = rn(cid, "adGroups", T.adGroup - gi);
    adGroupIndexes.push(ops.length);
    adGroupNames.push(adGroup);
    const bidInr = g.maxCpcInr ?? (manual ? defaultBid : undefined);
    ops.push({
      adGroupOperation: {
        create: { resourceName: adGroup, name: g.name.slice(0, 250), campaign, type: "SEARCH_STANDARD", status: paused, ...(bidInr ? { cpcBidMicros: micros(bidInr) } : {}) },
      },
    });
    dedupeKeywords(g.keywords).keywords.forEach((k) =>
      ops.push({
        adGroupCriterionOperation: {
          create: {
            adGroup, status: "ENABLED", keyword: { text: k.text, matchType: k.matchType },
            ...(k.maxCpcInr ? { cpcBidMicros: micros(k.maxCpcInr) } : {}),
            ...(k.finalUrl ? { finalUrls: [k.finalUrl] } : {}),
          },
        },
      }));
    const r = g.rsa;
    const pinH = new Map((r.pins?.headlines ?? []).map((p) => [p.text, `HEADLINE_${p.position}`]));
    const pinD = new Map((r.pins?.descriptions ?? []).map((p) => [p.text, `DESCRIPTION_${p.position}`]));
    ops.push({
      adGroupAdOperation: {
        create: {
          adGroup, status: paused,
          ad: {
            finalUrls: [r.finalUrl ?? s.finalUrl],
            responsiveSearchAd: {
              headlines: [...new Set(r.headlines.map((x) => x.trim()).filter(Boolean))].map((text) => ({ text, ...(pinH.has(text) ? { pinnedField: pinH.get(text) } : {}) })),
              descriptions: [...new Set(r.descriptions.map((x) => x.trim()).filter(Boolean))].map((text) => ({ text, ...(pinD.has(text) ? { pinnedField: pinD.get(text) } : {}) })),
              ...(r.path1 ? { path1: r.path1 } : {}),
              ...(r.path2 ? { path2: r.path2 } : {}),
            },
          },
        },
      },
    });
  });

  // ----- assets + campaign links
  let tmp: number = T.asset;
  const asset = (fieldType: string, body: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    const resourceName = rn(cid, "assets", tmp--);
    ops.push({ assetOperation: { create: { resourceName, ...body, ...extra } } });
    ops.push({ campaignAssetOperation: { create: { campaign, asset: resourceName, fieldType } } });
  };
  const as = s.assets ?? {};
  (as.sitelinks ?? []).forEach((x) =>
    asset("SITELINK", { sitelinkAsset: { linkText: x.text, ...(x.description1 ? { description1: x.description1 } : {}), ...(x.description2 ? { description2: x.description2 } : {}) } }, { finalUrls: [x.finalUrl] }));
  [...new Set((as.callouts ?? []).map((c) => c.trim()).filter(Boolean))].forEach((t) => asset("CALLOUT", { calloutAsset: { calloutText: t } }));
  (as.structuredSnippets ?? []).forEach((x) => asset("STRUCTURED_SNIPPET", { structuredSnippetAsset: { header: x.header, values: x.values } }));
  if (as.call) asset("CALL", { callAsset: { countryCode: as.call.countryCode, phoneNumber: as.call.phoneNumber } });
  if (as.prices?.length) {
    asset("PRICE", {
      priceAsset: {
        type: "PRODUCT_TIERS", languageCode: "en",
        priceOfferings: as.prices.map((p) => ({
          header: p.header, description: p.description, finalUrl: p.finalUrl,
          price: { amountMicros: micros(p.priceInr), currencyCode: "INR" }, ...(p.unit ? { unit: p.unit } : {}),
        })),
      },
    });
  }
  (as.promotions ?? []).forEach((p) =>
    asset("PROMOTION", {
      promotionAsset: {
        promotionTarget: p.promotionTarget, languageCode: "en",
        // percent_off is in micros where 1,000,000 = 1%.
        ...(p.discountPercent ? { percentOff: String(Math.round(p.discountPercent * 1e6)) } : {}),
        ...(p.discountAmountInr && !p.discountPercent ? { moneyAmountOff: { amountMicros: micros(p.discountAmountInr), currencyCode: "INR" } } : {}),
        ...(p.promoCode ? { promotionCode: p.promoCode } : {}),
        ...(p.startDate ? { startDate: p.startDate } : {}),
        ...(p.endDate ? { endDate: p.endDate } : {}),
      },
    }, { finalUrls: [p.finalUrl] }));

  return {
    operations: ops,
    index: { budget: 0, campaign: campaignIdx, adGroup: adGroupIndexes[0], imageAssets: [] },
    resourceNames: { budget, campaign, adGroup: adGroupNames[0] },
  };
}

/** Counts of each operation kind, for confirm dialogs and the preview. */
export function countOperations(ops: MutateOp[]): { type: string; count: number }[] {
  const names: Record<string, string> = {
    campaignBudgetOperation: "Budget", campaignOperation: "Campaign", campaignCriterionOperation: "Targeting and negative rules",
    adGroupOperation: "Ad groups", adGroupCriterionOperation: "Keywords", adGroupAdOperation: "Ads", assetOperation: "Extras (sitelinks, callouts...)",
    campaignAssetOperation: "Extras attached to campaign", campaignSharedSetOperation: "Shared negative lists attached",
  };
  const m = new Map<string, number>();
  for (const o of ops) { const k = Object.keys(o)[0]; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([k, count]) => ({ type: names[k] ?? k, count }));
}

export { normalizeKeywordText };
