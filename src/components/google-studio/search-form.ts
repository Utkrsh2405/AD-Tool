import type { AdScheduleWindow, NegativeKeyword, SearchAssets, SearchBidding, SearchCampaignAdvancedSpec, SearchKeywordGroup, GeoSuggestion } from "@/lib/studio/google-contract";

export interface Form {
  name: string;
  budget: number | null;
  bidding: SearchBidding;
  finalUrl: string;
  trackingTemplate: string;
  finalUrlSuffix: string;
  groups: SearchKeywordGroup[];
  negatives: NegativeKeyword[];
  sharedListIds: string[];
  assets: SearchAssets;
  schedule: AdScheduleWindow[];
  devices: { mobilePct?: number; desktopPct?: number; tabletPct?: number };
  includePlaces: GeoSuggestion[];
  excludePlaces: GeoSuggestion[];
  indiaWide: boolean;
  radius: { lat: number; lng: number; radiusKm: number }[];
  presence: "PRESENCE" | "PRESENCE_OR_INTEREST";
  languageIds: string[];
  network: { searchNetwork: boolean; searchPartners: boolean; displayNetwork: boolean };
  audiences: { userListId: string; mode: "OBSERVATION" | "TARGETING" }[];
  startDate: string;
  endDate: string;
}

export const emptyGroup = (name = "Group 1"): SearchKeywordGroup => ({ name, keywords: [], rsa: { headlines: ["", "", ""], descriptions: ["", ""] } });

export const defaultForm = (): Form => ({
  name: "", budget: 1000, bidding: { strategy: "MAXIMIZE_CONVERSIONS" }, finalUrl: "", trackingTemplate: "", finalUrlSuffix: "utm_source=google&utm_medium=cpc&utm_campaign={campaignid}",
  groups: [emptyGroup()], negatives: [], sharedListIds: [], assets: {}, schedule: [], devices: {}, includePlaces: [], excludePlaces: [], indiaWide: true, radius: [], presence: "PRESENCE",
  languageIds: ["1000", "1023"], network: { searchNetwork: true, searchPartners: false, displayNetwork: false }, audiences: [], startDate: "", endDate: "",
});

const clean = (a: string[]) => a.map((s) => s.trim()).filter(Boolean);

export function toSpec(f: Form): SearchCampaignAdvancedSpec {
  const a = f.assets;
  const assets: SearchAssets = {
    ...(a.sitelinks?.filter((s) => s.text && s.finalUrl).length ? { sitelinks: a.sitelinks!.filter((s) => s.text && s.finalUrl) } : {}),
    ...(a.callouts?.length ? { callouts: a.callouts } : {}),
    ...(a.structuredSnippets?.filter((s) => s.header && s.values.length >= 3).length ? { structuredSnippets: a.structuredSnippets!.filter((s) => s.header && s.values.length >= 3) } : {}),
    ...(a.call?.phoneNumber ? { call: a.call } : {}),
    ...(a.prices?.length ? { prices: a.prices } : {}),
    ...(a.promotions?.length ? { promotions: a.promotions } : {}),
  };
  const ids = f.indiaWide && f.includePlaces.length === 0 ? ["2356"] : f.includePlaces.map((p) => p.id);
  return {
    name: f.name.trim(), budgetDailyInr: f.budget ?? 0, bidding: f.bidding, finalUrl: f.finalUrl.trim(),
    ...(f.trackingTemplate.trim() ? { trackingTemplate: f.trackingTemplate.trim() } : {}),
    ...(f.finalUrlSuffix.trim() ? { finalUrlSuffix: f.finalUrlSuffix.trim().replace(/^[?&]/, "") } : {}),
    groups: f.groups.map((g) => ({
      ...g, name: g.name.trim(),
      rsa: { ...g.rsa, headlines: clean(g.rsa.headlines), descriptions: clean(g.rsa.descriptions), finalUrl: g.rsa.finalUrl || undefined, path1: g.rsa.path1 || undefined, path2: g.rsa.path2 || undefined },
    })),
    negatives: { campaign: f.negatives, sharedListIds: f.sharedListIds },
    ...(Object.keys(assets).length ? { assets } : {}),
    ...(f.schedule.length ? { schedule: f.schedule } : {}),
    ...(Object.values(f.devices).some((v) => v !== undefined && v !== 0) ? { devices: f.devices } : {}),
    locations: { includeIds: ids, ...(f.excludePlaces.length ? { excludeIds: f.excludePlaces.map((p) => p.id) } : {}), ...(f.radius.length ? { radius: f.radius } : {}), presence: f.presence },
    languageIds: f.languageIds, network: f.network, ...(f.audiences.length ? { audiences: f.audiences } : {}),
    ...(f.startDate ? { startDate: f.startDate } : {}), ...(f.endDate ? { endDate: f.endDate } : {}),
  };
}

/** Rehydrates a saved spec (draft/template/duplicate). Place names are unknown, so they show as ids. */
export function fromSpec(s: SearchCampaignAdvancedSpec, asCopy = false): Form {
  const d = defaultForm();
  const place = (id: string): GeoSuggestion => ({ id, name: `Area ${id}`, canonicalName: `Area ${id}`, type: "Other" });
  const india = s.locations.includeIds.length === 1 && s.locations.includeIds[0] === "2356";
  return {
    ...d, name: asCopy ? `${s.name} (copy)` : s.name, budget: s.budgetDailyInr, bidding: s.bidding, finalUrl: s.finalUrl, trackingTemplate: s.trackingTemplate ?? "", finalUrlSuffix: s.finalUrlSuffix ?? "",
    groups: s.groups.length ? s.groups : d.groups, negatives: s.negatives?.campaign ?? [], sharedListIds: s.negatives?.sharedListIds ?? [], assets: s.assets ?? {}, schedule: s.schedule ?? [], devices: s.devices ?? {},
    indiaWide: india, includePlaces: india ? [] : s.locations.includeIds.map(place), excludePlaces: (s.locations.excludeIds ?? []).map(place), radius: s.locations.radius ?? [], presence: s.locations.presence,
    languageIds: s.languageIds, network: s.network, audiences: s.audiences ?? [], startDate: s.startDate ?? "", endDate: s.endDate ?? "",
  };
}

export function completeness(f: Form): Record<string, boolean> {
  const g = f.groups;
  return {
    basics: f.name.trim().length > 0 && /^https?:\/\/.+\..+/.test(f.finalUrl.trim()),
    budget: !!f.budget && f.budget >= 100 && (f.bidding.strategy !== "TARGET_CPA" || !!f.bidding.targetCpaInr) && (f.bidding.strategy !== "TARGET_ROAS" || !!f.bidding.targetRoas),
    where: f.languageIds.length > 0 && (f.indiaWide || f.includePlaces.length > 0 || f.radius.length > 0),
    schedule: !f.startDate || !f.endDate || f.endDate >= f.startDate,
    keywords: g.length > 0 && g.every((x) => x.keywords.length > 0 && x.name.trim().length > 0),
    ads: g.length > 0 && g.every((x) => x.rsa.headlines.filter((h) => h.trim()).length >= 3 && x.rsa.descriptions.filter((h) => h.trim()).length >= 2),
    extensions: ((f.assets.sitelinks?.length ?? 0) + (f.assets.callouts?.length ?? 0)) > 0,
    audiences: true,
    tracking: true,
  };
}
