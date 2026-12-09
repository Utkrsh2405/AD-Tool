/** Live-management writes for Google Ads: edit, duplicate, remove. */
import type { EntityChange, GoogleCampaignSpec } from "@/lib/campaigns/types";
import { fromMicros, toMicros } from "@/lib/campaigns/money";
import { digits, googleAdsMutateBatch, googleAdsSearch, num, pick, str, type GoogleRow } from "./client";
import { buildSearchMutateOperations } from "./write-builders";
import { UnsupportedError } from "./write-errors";

const needNum = (v: number | undefined, label: string) => {
  if (v === undefined || !Number.isFinite(v) || v <= 0) throw new UnsupportedError(`${label} must be a number above zero.`);
  return v;
};
const onlyId = (s: string) => s.split("/").pop() ?? s;

export async function applyGoogleChange(
  connectionId: string, customerId: string, loginCustomerId: string | undefined,
  level: "CAMPAIGN" | "ADSET", externalId: string, change: EntityChange,
  /** Pre-flight check on the live values; throw to abort before any write. */
  guard?: (before: Record<string, unknown>) => void,
): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  const cid = digits(customerId);
  const id = digits(externalId);
  const opts = { loginCustomerId };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const ops: unknown[] = [];
  if (change.lifetimeBudget !== undefined) throw new UnsupportedError("Google Ads campaigns use a daily budget. Lifetime budgets are not supported here.");

  if (level === "ADSET") {
    const [row] = await googleAdsSearch(connectionId, cid, `SELECT ad_group.id, ad_group.status, ad_group.cpc_bid_micros FROM ad_group WHERE ad_group.id = ${id}`, opts);
    if (!row) throw new UnsupportedError("We could not find this ad group in Google Ads.");
    if (change.dailyBudget !== undefined || change.targetRoas !== undefined) throw new UnsupportedError("Budgets and target ROAS are set on the campaign in Google Ads, not the ad group.");
    const resourceName = `customers/${cid}/adGroups/${id}`;
    if (change.status) {
      before.status = str(pick(row, "adGroup.status")); after.status = change.status === "ACTIVE" ? "ENABLED" : "PAUSED";
      ops.push({ adGroupOperation: { update: { resourceName, status: after.status }, updateMask: "status" } });
    }
    if (change.bidAmount !== undefined) {
      before.bidAmount = fromMicros(num(pick(row, "adGroup.cpcBidMicros"))); after.bidAmount = needNum(change.bidAmount, "Bid");
      ops.push({ adGroupOperation: { update: { resourceName, cpcBidMicros: String(toMicros(change.bidAmount)) }, updateMask: "cpc_bid_micros" } });
    }
  } else {
    const gaql = `SELECT campaign.id, campaign.status, campaign.bidding_strategy, campaign.bidding_strategy_type, campaign.campaign_budget, campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${id}`;
    const [row] = await googleAdsSearch(connectionId, cid, gaql, opts);
    if (!row) throw new UnsupportedError("We could not find this campaign in Google Ads.");
    const resourceName = `customers/${cid}/campaigns/${id}`;
    if (change.status) {
      before.status = str(pick(row, "campaign.status")); after.status = change.status === "ACTIVE" ? "ENABLED" : "PAUSED";
      ops.push({ campaignOperation: { update: { resourceName, status: after.status }, updateMask: "status" } });
    }
    if (change.dailyBudget !== undefined) {
      if (pick(row, "campaignBudget.explicitlyShared") === true) throw new UnsupportedError("This campaign uses a budget shared with other campaigns. Change it in Google Ads.");
      const budget = str(pick(row, "campaign.campaignBudget"));
      if (!budget) throw new UnsupportedError("We could not find the budget of this campaign.");
      before.dailyBudget = fromMicros(num(pick(row, "campaignBudget.amountMicros"))); after.dailyBudget = needNum(change.dailyBudget, "Budget");
      ops.push({ campaignBudgetOperation: { update: { resourceName: budget, amountMicros: String(toMicros(change.dailyBudget)) }, updateMask: "amount_micros" } });
    }
    if (change.targetRoas !== undefined) {
      if (str(pick(row, "campaign.biddingStrategy"))) throw new UnsupportedError("This campaign uses a shared bidding strategy. Change the target ROAS in Google Ads.");
      const t = needNum(change.targetRoas, "Target ROAS");
      const type = str(pick(row, "campaign.biddingStrategyType"));
      if (type === "TARGET_ROAS") {
        before.targetRoas = num(pick(row, "campaign.targetRoas.targetRoas"));
        ops.push({ campaignOperation: { update: { resourceName, targetRoas: { targetRoas: t } }, updateMask: "target_roas.target_roas" } });
      } else if (type === "MAXIMIZE_CONVERSION_VALUE") {
        before.targetRoas = num(pick(row, "campaign.maximizeConversionValue.targetRoas"));
        ops.push({ campaignOperation: { update: { resourceName, maximizeConversionValue: { targetRoas: t } }, updateMask: "maximize_conversion_value.target_roas" } });
      } else throw new UnsupportedError("The bidding strategy of this campaign does not use a target ROAS.");
      after.targetRoas = t;
    }
    if (change.bidAmount !== undefined) throw new UnsupportedError("Bids are set on ad groups in Google Ads, not on the campaign.");
  }
  if (!ops.length) throw new UnsupportedError("Nothing to change.");
  guard?.(before);
  await googleAdsMutateBatch(connectionId, cid, ops, opts);
  return { before, after };
}

const REMOVE_KEY: Record<string, string> = { campaigns: "campaignOperation", campaignBudgets: "campaignBudgetOperation", adGroups: "adGroupOperation", assetGroups: "assetGroupOperation" };

/** Removes campaigns / budgets / ad groups / asset groups by resource name. Assets cannot be removed and are skipped. */
export async function removeGoogleObjects(connectionId: string, customerId: string, loginCustomerId: string | undefined, resourceNames: string[]): Promise<void> {
  const cid = digits(customerId);
  const ops = resourceNames
    .map((r) => ({ r, key: REMOVE_KEY[r.split("/")[2] ?? ""] }))
    .filter((x) => x.key && x.r.startsWith(`customers/${cid}/`))
    .map((x) => ({ [x.key as string]: { remove: x.r } }));
  if (ops.length) await googleAdsMutateBatch(connectionId, cid, ops, { loginCustomerId });
}

const BIDDING_OK = new Set(["MAXIMIZE_CONVERSION_VALUE", "TARGET_ROAS", "MAXIMIZE_CONVERSIONS", "TARGET_CPA", "MANUAL_CPC"]);

/**
 * Best effort: duplicates SEARCH campaigns (first ad group: keywords + one RSA), always PAUSED.
 * PMax and Shopping are not supported: relaunch from the wizard instead.
 */
export async function duplicateGoogleCampaign(
  connectionId: string, customerId: string, loginCustomerId: string | undefined, campaignId: string, opts: { newName?: string } = {},
): Promise<{ newId: string }> {
  const cid = digits(customerId);
  const id = digits(campaignId);
  const o = { loginCustomerId };
  const q = (gaql: string) => googleAdsSearch(connectionId, cid, gaql, o);
  const [c] = await q(`SELECT campaign.name, campaign.advertising_channel_type, campaign.bidding_strategy, campaign.bidding_strategy_type, campaign.target_roas.target_roas, campaign.maximize_conversion_value.target_roas, campaign.target_cpa.target_cpa_micros, campaign.maximize_conversions.target_cpa_micros, campaign.final_url_suffix, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${id}`);
  if (!c) throw new UnsupportedError("We could not find this campaign in Google Ads.");
  if (str(pick(c, "campaign.advertisingChannelType")) !== "SEARCH")
    throw new UnsupportedError("Copying Performance Max and Shopping campaigns is not supported yet. Use Duplicate inside Google Ads, or launch a new one from the wizard.");
  const strat = str(pick(c, "campaign.biddingStrategyType")) ?? "";
  if (str(pick(c, "campaign.biddingStrategy")) || !BIDDING_OK.has(strat)) throw new UnsupportedError("This campaign uses a shared or unusual bidding strategy that we cannot copy safely.");

  const crit = await q(`SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant, campaign_criterion.keyword.text FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.status != REMOVED`);
  if (crit.some((r) => pick(r, "campaignCriterion.negative") === true && str(pick(r, "campaignCriterion.type")) === "LOCATION"))
    throw new UnsupportedError("This campaign excludes some locations, which we cannot copy safely. Use Duplicate inside Google Ads.");
  const ids = (k: string) => crit.filter((r) => pick(r, "campaignCriterion.negative") !== true).map((r) => str(pick(r, k))).filter((x): x is string => !!x).map(onlyId);
  const kws = await q(`SELECT ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.negative FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group_criterion.type = KEYWORD AND ad_group_criterion.status != REMOVED AND ad_group.status != REMOVED`);
  const ads = await q(`SELECT ad_group.id, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.ad.type = RESPONSIVE_SEARCH_AD AND ad_group_ad.status != REMOVED`);
  const ad = ads[0];
  if (new Set(ads.map((a) => str(pick(a, "adGroup.id")))).size > 1 || new Set(kws.map((k) => str(pick(k, "adGroup.id")))).size > 1 || ads.length > 1)
    throw new UnsupportedError("This campaign has more than one ad group or ad, and we can only copy simple ones. Use Duplicate inside Google Ads.");
  if (!ad) throw new UnsupportedError("This campaign has no responsive search ad we can copy.");
  const groupId = str(pick(ad, "adGroup.id"));
  const texts = (k: string) => ((pick(ad, k) as { text?: string }[] | undefined) ?? []).map((t) => t.text ?? "").filter(Boolean);
  const own = (r: GoogleRow) => str(pick(r, "adGroup.id")) === groupId;
  const mt = (r: GoogleRow) => (str(pick(r, "adGroupCriterion.keyword.matchType")) ?? "BROAD") as "BROAD" | "PHRASE" | "EXACT";
  const roas = num(pick(c, "campaign.targetRoas.targetRoas")) || num(pick(c, "campaign.maximizeConversionValue.targetRoas")) || undefined;
  const cpa = num(pick(c, "campaign.targetCpa.targetCpaMicros")) || num(pick(c, "campaign.maximizeConversions.targetCpaMicros"));
  const spec: GoogleCampaignSpec = {
    kind: "SEARCH", adAccountId: "", budgetDaily: fromMicros(num(pick(c, "campaignBudget.amountMicros"))),
    bidding: strat as GoogleCampaignSpec["bidding"], targetRoas: roas, targetCpa: cpa ? fromMicros(cpa) : undefined,
    geoTargetIds: ids("campaignCriterion.location.geoTargetConstant"), languageIds: ids("campaignCriterion.language.languageConstant"),
    search: {
      finalUrl: ((pick(ad, "adGroupAd.ad.finalUrls") as string[] | undefined) ?? [])[0] ?? "",
      keywords: kws.filter((r) => own(r) && pick(r, "adGroupCriterion.negative") !== true).map((r) => ({ text: str(pick(r, "adGroupCriterion.keyword.text")) ?? "", match: mt(r) })),
      negativeKeywords: crit.filter((r) => pick(r, "campaignCriterion.negative") === true).map((r) => str(pick(r, "campaignCriterion.keyword.text")) ?? "").filter(Boolean),
      headlines: texts("adGroupAd.ad.responsiveSearchAd.headlines"),
      descriptions: texts("adGroupAd.ad.responsiveSearchAd.descriptions"),
    },
  };
  const name = opts.newName ?? `${str(pick(c, "campaign.name")) ?? "Campaign"} (copy)`;
  const built = buildSearchMutateOperations({ customerId: cid, draftId: `copy-${id}-${Date.now()}`, name, spec, startPaused: true, finalUrlSuffix: str(pick(c, "campaign.finalUrlSuffix")) ?? "" });
  const res = await googleAdsMutateBatch(connectionId, cid, built.operations, o);
  const newRn = str(pick(res[built.index.campaign] ?? {}, "campaignResult.resourceName"));
  if (!newRn) throw new UnsupportedError("Google did not return the new campaign id.");
  return { newId: onlyId(newRn) };
}
