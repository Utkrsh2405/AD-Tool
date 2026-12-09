import type { MetaCatalogAudienceInput, MetaEngagementAudienceInput, MetaWebsiteAudienceInput, MetaOptimizationGoal } from "@/lib/studio/meta-contract";

/** Pure builders for Meta custom-audience `rule` JSON. Event strings flagged UNVERIFIED in docs/research/meta-advanced.md. */
const DAY = 86_400;
export const clampRetention = (days: number, max = 180) => Math.min(Math.max(Math.round(days) || 30, 1), max);
const secs = (days: number, max?: number) => clampRetention(days, max) * DAY;
type Filter = { field: string; operator: string; value: string };
const rule = (sources: { id: string; type: string }[], retention: number, filters: Filter[]) => ({
  event_sources: sources,
  retention_seconds: retention,
  filter: { operator: "and", filters },
});
const ev = (value: string): Filter => ({ field: "event", operator: "eq", value });

export function websiteRule(i: MetaWebsiteAudienceInput) {
  const src = [{ id: i.pixelId, type: "pixel" }];
  const r = secs(i.retentionDays);
  const filters: Filter[] =
    i.rule.type === "ALL_VISITORS" ? [{ field: "url", operator: "i_contains", value: "" }]
    : i.rule.type === "URL_CONTAINS" ? [{ field: "url", operator: "i_contains", value: i.rule.value }]
    : [ev(i.rule.eventName), ...(i.rule.urlContains ? [{ field: "url", operator: "i_contains", value: i.rule.urlContains }] : [])];
  const out: Record<string, unknown> = { inclusions: { operator: "or", rules: [rule(src, r, filters)] } };
  if (i.excludeEvent) out.exclusions = { operator: "or", rules: [rule(src, r, [ev(i.excludeEvent.eventName)])] };
  return out;
}

const PAGE_EVENTS = { ANYONE: "page_engaged", POST_ENGAGED: "page_post_interaction", MESSAGED: "page_messaged", SAVED: "page_or_post_save" } as const;
const IG_EVENTS = { ANYONE: "ig_business_profile_all", POST_ENGAGED: "ig_business_profile_engaged", MESSAGED: "ig_user_messaged", SAVED: "ig_business_profile_ad_saved", FOLLOWERS: "ig_business_profile_follower" } as const;
const VIDEO_EVENTS = { "3S": "video_watched", "10S": "video_view_10s", "25PCT": "video_view_25_percent", "50PCT": "video_view_50_percent", "75PCT": "video_view_75_percent", "95PCT": "video_view_95_percent" } as const;

export function engagementRule(i: MetaEngagementAudienceInput) {
  const r = secs(i.retentionDays, 365);
  const s = i.source;
  if (s.type === "FACEBOOK_PAGE") return { inclusions: { operator: "or", rules: [rule([{ id: s.pageId, type: "page" }], r, [ev(PAGE_EVENTS[s.event])])] } };
  if (s.type === "INSTAGRAM") return { inclusions: { operator: "or", rules: [rule([{ id: s.instagramId, type: "ig_business" }], r, [ev(IG_EVENTS[s.event])])] } };
  if (s.type === "VIDEO") return { inclusions: { operator: "or", rules: [rule(s.videoIds.map((id) => ({ id, type: "video" })), r, [ev(VIDEO_EVENTS[s.event])])] } };
  const src = s.formIds.map((id) => ({ id, type: "lead_generation" }));
  if (s.event === "OPENED_NOT_SUBMITTED")
    return { inclusions: { operator: "or", rules: [rule(src, r, [ev("lead_generation_opened")])] }, exclusions: { operator: "or", rules: [rule(src, r, [ev("lead_generation_submitted")])] } };
  return { inclusions: { operator: "or", rules: [rule(src, r, [ev(s.event === "OPENED" ? "lead_generation_opened" : "lead_generation_submitted")])] } };
}

const CATALOG_EVENTS: Record<MetaCatalogAudienceInput["event"], { inc: string; exc?: string }> = {
  VIEWED: { inc: "ViewContent" }, ADDED_TO_CART: { inc: "AddToCart" }, VIEWED_NOT_PURCHASED: { inc: "ViewContent", exc: "Purchase" },
  ADDED_NOT_PURCHASED: { inc: "AddToCart", exc: "Purchase" }, PURCHASED: { inc: "Purchase" },
};
export function catalogRule(i: MetaCatalogAudienceInput) {
  const e = CATALOG_EVENTS[i.event];
  const src = [{ id: i.catalogId, type: "catalog" }];
  const r = secs(i.retentionDays);
  const out: Record<string, unknown> = { inclusions: { operator: "or", rules: [rule(src, r, [ev(e.inc)])] } };
  if (e.exc) out.exclusions = { operator: "or", rules: [rule(src, r, [ev(e.exc)])] };
  return out;
}

/** Lookalike ratio 1..10 percent -> 0.01..0.10 (Meta accepts 0.01-0.20). */
export const ratioFromPct = (pct: number) => Math.round(pct) / 100;
export function lookalikeName(pattern: string | undefined, name: string, pct: number) {
  return (pattern ?? "{name} - Lookalike {pct}%").replace("{name}", name).replace("{pct}", String(pct));
}
/** v27+ rejects lookalike_spec.country; v26 and earlier require it. */
export const apiMajor = (v: string) => Number(v.match(/v?(\d+)/)?.[1] ?? 25);
export function lookalikeSpec(ratio: number, country: string, apiVersion: string) {
  return apiMajor(apiVersion) >= 27 ? { type: "similarity", ratio } : { type: "similarity", ratio, country };
}
export const reachTier = (lower: number, upper: number): "TOO_NARROW" | "IDEAL" | "BROAD" =>
  upper < 100_000 ? "TOO_NARROW" : lower > 100_000_000 ? "BROAD" : "IDEAL";
export const goalForEstimate = (g?: MetaOptimizationGoal) => g ?? "REACH";
