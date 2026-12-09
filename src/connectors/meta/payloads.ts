import type { CreativeSpec, MetaCampaignSpec } from "@/lib/campaigns/types";
import { toMetaMinor } from "@/lib/campaigns/money";

/**
 * Pure request-body builders for the Meta Marketing API (no network, no env).
 * All budgets are converted to minor units (rupees * 100) via toMetaMinor.
 * Object/array values are JSON-encoded strings because we post x-www-form-urlencoded.
 */
export type MetaPayload = Record<string, string | number | boolean>;

/** Meta CTA enum values we allow through; anything else falls back to SHOP_NOW. */
const CTAS = new Set(["SHOP_NOW", "LEARN_MORE", "BUY_NOW", "ORDER_NOW", "GET_OFFER", "SIGN_UP", "SUBSCRIBE", "CONTACT_US"]);
export const safeCta = (c: string) => (CTAS.has(c) ? c : "SHOP_NOW");

const isAdvPlus = (s: MetaCampaignSpec) => s.kind === "ADVANTAGE_PLUS_SHOPPING";
const isCbo = (s: MetaCampaignSpec) => s.budget.level === "CBO" || isAdvPlus(s);

/** Effective bid choice: advanced.bid wins over the basic spec fields. Money in INR rupees. */
export function effectiveBid(s: MetaCampaignSpec): { strategy: "LOWEST_COST" | "COST_CAP" | "BID_CAP" | "ROAS_FLOOR"; capInr?: number; roasFloor?: number } {
  const b = s.advanced?.bid;
  if (b) return { strategy: b.strategy, capInr: b.capInr ?? s.bidAmount, roasFloor: b.roasFloor ?? s.targetRoas };
  return { strategy: s.bidStrategy, capInr: s.bidAmount, roasFloor: s.targetRoas };
}

function bidStrategyName(s: MetaCampaignSpec): string {
  const b = effectiveBid(s).strategy;
  if (b === "COST_CAP") return "COST_CAP";
  if (b === "BID_CAP") return "LOWEST_COST_WITH_BID_CAP";
  if (b === "ROAS_FLOOR") return "LOWEST_COST_WITH_MIN_ROAS";
  return "LOWEST_COST_WITHOUT_CAP";
}

/** Meta special_ad_categories values (NONE is expressed as an empty list). */
export function specialCategories(s: MetaCampaignSpec): string[] {
  return (s.advanced?.specialAdCategories ?? []).filter((c) => c !== "NONE");
}

function budgetFields(s: MetaCampaignSpec): MetaPayload {
  const minor = String(toMetaMinor(s.budget.amount));
  return s.budget.type === "DAILY" ? { daily_budget: minor } : { lifetime_budget: minor };
}

/** POST /act_<id>/campaigns. status is always explicit. */
export function buildCampaignPayload(a: { name: string; spec: MetaCampaignSpec; startPaused: boolean }): MetaPayload {
  const p: MetaPayload = {
    name: a.name,
    objective: "OUTCOME_SALES",
    status: a.startPaused ? "PAUSED" : "ACTIVE",
    special_ad_categories: JSON.stringify(specialCategories(a.spec)),
  };
  if (specialCategories(a.spec).length) p.special_ad_category_country = '["IN"]';
  if (isCbo(a.spec)) {
    Object.assign(p, budgetFields(a.spec), { bid_strategy: bidStrategyName(a.spec) });
  } else {
    // ABO: budgets live on the ad sets; Meta requires an explicit flag when the campaign has no budget.
    p.is_adset_budget_sharing_enabled = false;
  }
  return p;
}

export interface AdSetBuildArgs {
  name: string;
  campaignId: string;
  spec: MetaCampaignSpec;
  startPaused: boolean;
  pixelId?: string;
  productSetExternalId?: string;
  /** Resolved Meta region keys (from targetingsearch). */
  regionKeys?: string[];
}

/** Explicit placements: publisher_platforms plus per-platform position lists. */
export function placementTargeting(pl: NonNullable<NonNullable<MetaCampaignSpec["advanced"]>["placements"]>): Record<string, unknown> {
  const t: Record<string, unknown> = {};
  const platforms: string[] = [];
  if (pl.facebook?.length) { platforms.push("facebook"); t.facebook_positions = pl.facebook; }
  if (pl.instagram?.length) { platforms.push("instagram"); t.instagram_positions = pl.instagram; }
  if (pl.audienceNetwork?.length) { platforms.push("audience_network"); t.audience_network_positions = pl.audienceNetwork; }
  if (pl.messenger?.length) {
    platforms.push("messenger");
    t.messenger_positions = pl.messenger.map((m) => (m === "inbox" ? "messenger_home" : m));
  }
  if (platforms.length) t.publisher_platforms = platforms;
  return t;
}

export function buildTargeting(spec: MetaCampaignSpec, regionKeys: string[] = []): Record<string, unknown> {
  // Regions replace the country: sending both would widen targeting to the whole country.
  const adv = spec.advanced;
  const regionList = [...regionKeys.map((key) => ({ key })), ...(adv?.regions ?? []).map((r) => ({ key: r.key }))];
  const cityList = (adv?.cities ?? []).map((c) => ({ key: c.key, radius: c.radiusKm ?? 17, distance_unit: "kilometer" }));
  const geo: Record<string, unknown> =
    regionList.length || cityList.length
      ? { ...(regionList.length ? { regions: regionList } : {}), ...(cityList.length ? { cities: cityList } : {}) }
      : { countries: spec.audience.countries.length ? spec.audience.countries : ["IN"] };
  const t: Record<string, unknown> = {
    geo_locations: geo,
    age_min: spec.audience.ageMin,
    age_max: spec.audience.ageMax,
    targeting_automation: { advantage_audience: (adv?.advantagePlusAudience ?? spec.audience.advantagePlusAudience) || isAdvPlus(spec) ? 1 : 0 },
  };
  if (spec.audience.genders !== "all") t.genders = [spec.audience.genders === "male" ? 1 : 2];
  // Advantage+ shopping must not carry placement restrictions; AUTOMATIC omits them too.
  if (!isAdvPlus(spec) && spec.placements !== "AUTOMATIC") {
    const platforms: string[] = [];
    if (spec.placements.facebook) platforms.push("facebook");
    if (spec.placements.instagram) platforms.push("instagram");
    t.publisher_platforms = platforms;
  }
  if (!isAdvPlus(spec) && adv?.placements) Object.assign(t, placementTargeting(adv.placements));
  if (adv?.includeAudienceIds?.length) t.custom_audiences = adv.includeAudienceIds.map((id) => ({ id }));
  if (adv?.excludeAudienceIds?.length) t.excluded_custom_audiences = adv.excludeAudienceIds.map((id) => ({ id }));
  const flex: Record<string, unknown> = {};
  if (adv?.interests?.length) flex.interests = adv.interests.map(({ id, name }) => ({ id, name }));
  if (adv?.behaviors?.length) flex.behaviors = adv.behaviors.map(({ id, name }) => ({ id, name }));
  if (Object.keys(flex).length) t.flexible_spec = [flex];
  if (adv?.languages?.length) t.locales = adv.languages.map((l) => l.id);
  return t;
}

/** POST /act_<id>/adsets. */
export function buildAdSetPayload(a: AdSetBuildArgs): MetaPayload {
  const s = a.spec;
  const promoted: Record<string, string> =
    s.kind === "CATALOG_SALES" && a.productSetExternalId
      ? { product_set_id: a.productSetExternalId }
      : { pixel_id: a.pixelId ?? "", custom_event_type: s.advanced?.conversionEvent ?? "PURCHASE" };
  const p: MetaPayload = {
    name: a.name,
    campaign_id: a.campaignId,
    status: a.startPaused ? "PAUSED" : "ACTIVE",
    billing_event: "IMPRESSIONS",
    optimization_goal: s.advanced?.optimizationGoal ?? (effectiveBid(s).strategy === "ROAS_FLOOR" ? "VALUE" : "OFFSITE_CONVERSIONS"),
    destination_type: "WEBSITE",
    promoted_object: JSON.stringify(promoted),
    targeting: JSON.stringify(buildTargeting(s, a.regionKeys)),
  };
  if (s.startTime) p.start_time = s.startTime;
  if (s.endTime) p.end_time = s.endTime;
  if (!isCbo(s)) {
    Object.assign(p, budgetFields(s), { bid_strategy: bidStrategyName(s) });
  }
  const bid = effectiveBid(s);
  // Cap amounts are rupees -> minor units; ROAS floor is a ratio scaled by 10,000 (2.5x -> 25000).
  if ((bid.strategy === "COST_CAP" || bid.strategy === "BID_CAP") && bid.capInr) p.bid_amount = String(toMetaMinor(bid.capInr));
  if (bid.strategy === "ROAS_FLOOR" && bid.roasFloor) {
    p.bid_constraints = JSON.stringify({ roas_average_floor: Math.round(bid.roasFloor * 10000) });
  }
  const adv = s.advanced;
  if (adv?.attributionWindow) {
    const spec: { event_type: string; window_days: number }[] = [{ event_type: "CLICK_THROUGH", window_days: adv.attributionWindow.click }];
    if (adv.attributionWindow.view) spec.push({ event_type: "VIEW_THROUGH", window_days: adv.attributionWindow.view });
    p.attribution_spec = JSON.stringify(spec);
  }
  // Dayparting only works with a lifetime budget (validator reports it); never send it with a daily budget.
  if (adv?.schedule?.length && s.budget.type === "LIFETIME") {
    p.adset_schedule = JSON.stringify(
      adv.schedule.map((w) => ({ start_minute: w.startMinute, end_minute: w.endMinute, days: w.days, timezone_type: "ADVERTISER" })),
    );
    p.pacing_type = '["day_parting"]';
  }
  if (adv?.dynamicCreative) p.is_dynamic_creative = true;
  if (adv?.frequencyCap && p.optimization_goal === "REACH")
    p.frequency_control_specs = JSON.stringify([{ event: "IMPRESSIONS", interval_days: adv.frequencyCap.intervalDays, max_frequency: adv.frequencyCap.maxImpressions }]);
  return p;
}

export interface CreativeBuildArgs {
  name: string;
  pageId: string;
  instagramUserId?: string;
  creative: CreativeSpec;
  imageHash?: string;
  videoId?: string;
  /** Required by Meta for video_data. */
  thumbnailUrl?: string;
  /** Output of metaUrlTags(); optional. */
  urlTags?: string;
  productSetExternalId?: string;
}

export function buildObjectStorySpec(a: CreativeBuildArgs): Record<string, unknown> {
  const c = a.creative;
  const cta = { type: safeCta(c.cta), value: { link: c.landingUrl } };
  const spec: Record<string, unknown> = { page_id: a.pageId };
  if (a.instagramUserId) spec.instagram_user_id = a.instagramUserId;
  if (a.productSetExternalId) {
    spec.template_data = {
      message: c.primaryText,
      name: c.headline,
      description: c.description ?? "",
      link: c.landingUrl,
      call_to_action: { type: safeCta(c.cta) },
    };
  } else if (a.videoId) {
    spec.video_data = {
      video_id: a.videoId,
      message: c.primaryText,
      title: c.headline,
      link_description: c.description ?? "",
      image_url: a.thumbnailUrl ?? "",
      call_to_action: cta,
    };
  } else {
    spec.link_data = {
      image_hash: a.imageHash ?? "",
      link: c.landingUrl,
      message: c.primaryText,
      name: c.headline,
      description: c.description ?? "",
      call_to_action: cta,
    };
  }
  return spec;
}

/** POST /act_<id>/adcreatives. */
export function buildCreativePayload(a: CreativeBuildArgs): MetaPayload {
  const p: MetaPayload = { name: a.name, object_story_spec: JSON.stringify(buildObjectStorySpec(a)) };
  if (a.urlTags) p.url_tags = a.urlTags;
  if (a.productSetExternalId) p.product_set_id = a.productSetExternalId;
  return p;
}

/** POST /act_<id>/ads. */
export function buildAdPayload(a: { name: string; adSetId: string; creativeId: string; startPaused: boolean }): MetaPayload {
  return {
    name: a.name,
    adset_id: a.adSetId,
    creative: JSON.stringify({ creative_id: a.creativeId }),
    status: a.startPaused ? "PAUSED" : "ACTIVE",
  };
}

/** Dynamic creative: one creative holding all assets/texts (asset_feed_spec); Meta mixes them. Image ads only. */
export function buildDynamicCreativePayload(a: {
  name: string;
  pageId: string;
  instagramUserId?: string;
  creatives: CreativeSpec[];
  imageHashes: string[];
  urlTags?: string;
}): MetaPayload {
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
  const first = a.creatives[0];
  const feed = {
    images: uniq(a.imageHashes).map((hash) => ({ hash })),
    bodies: uniq(a.creatives.map((c) => c.primaryText)).map((text) => ({ text })),
    titles: uniq(a.creatives.map((c) => c.headline)).map((text) => ({ text })),
    descriptions: uniq(a.creatives.map((c) => c.description)).map((text) => ({ text })),
    link_urls: uniq([first.landingUrl]).map((website_url) => ({ website_url })),
    call_to_action_types: uniq(a.creatives.map((c) => safeCta(c.cta))),
    ad_formats: ["SINGLE_IMAGE"],
  };
  const story: Record<string, unknown> = { page_id: a.pageId };
  if (a.instagramUserId) story.instagram_user_id = a.instagramUserId;
  const p: MetaPayload = { name: a.name, object_story_spec: JSON.stringify(story), asset_feed_spec: JSON.stringify(feed) };
  if (a.urlTags) p.url_tags = a.urlTags;
  return p;
}
