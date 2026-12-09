import type { CampaignDraftSpec, GoogleCampaignSpec, MetaCampaignSpec, CreativeSpec } from "@/lib/campaigns/types";
import { DEFAULT_UTM } from "@/lib/campaigns/utm";

export interface AssetView {
  id: string;
  kind: "IMAGE" | "VIDEO";
  name: string;
  url: string;
  width: number | null;
  height: number | null;
}
export interface AdAccountView { id: string; name: string; externalId: string; platform: "META" | "GOOGLE"; pageId: string | null; pixelId: string | null; merchantCenterId: string | null }
export interface LabelSetView { id: string; name: string; slot: string; value: string; memberCount: number }
export interface WizardOptions { accounts: AdAccountView[]; labelSets: LabelSetView[]; assets: AssetView[] }
export interface FieldError { path: string; message: string }

export const STEPS = ["Goal", "Setup", "Creatives", "Tracking", "Previews", "Review"] as const;

export interface WizardState {
  draftId?: string;
  step: number;
  spec: CampaignDraftSpec;
  errors: FieldError[];
  saving: "idle" | "saving" | "saved" | "error";
}

export type Action =
  | { type: "patch"; fn: (s: CampaignDraftSpec) => CampaignDraftSpec }
  | { type: "step"; step: number }
  | { type: "errors"; errors: FieldError[] }
  | { type: "saving"; value: WizardState["saving"] }
  | { type: "draftId"; id: string };

export function reducer(s: WizardState, a: Action): WizardState {
  switch (a.type) {
    case "patch": return { ...s, spec: a.fn(s.spec), saving: "idle" };
    case "step": return { ...s, step: Math.max(0, Math.min(STEPS.length - 1, a.step)) };
    case "errors": return { ...s, errors: a.errors };
    case "saving": return { ...s, saving: a.value };
    case "draftId": return { ...s, draftId: a.id };
  }
}

export const emptyCreative = (assetId: string, landingUrl = ""): CreativeSpec => ({
  assetId, primaryText: "", headline: "", description: "", cta: "SHOP_NOW", landingUrl,
});

export function defaultMeta(adAccountId: string): MetaCampaignSpec {
  return {
    kind: "ADVANTAGE_PLUS_SHOPPING",
    adAccountId,
    budget: { type: "DAILY", amount: 1000, level: "CBO" },
    bidStrategy: "LOWEST_COST",
    audience: { countries: ["IN"], ageMin: 18, ageMax: 65, genders: "all", advantagePlusAudience: true },
    placements: "AUTOMATIC",
    creatives: [],
  };
}

export function defaultGoogle(adAccountId: string): GoogleCampaignSpec {
  return {
    kind: "PMAX",
    adAccountId,
    budgetDaily: 1000,
    bidding: "MAXIMIZE_CONVERSION_VALUE",
    geoTargetIds: ["2356"],
    languageIds: ["1000", "1023"],
    pmax: {
      assetGroupName: "Main asset group", businessName: "", finalUrl: "",
      headlines: ["", "", ""], longHeadlines: [""], descriptions: ["", ""], imageAssetIds: [],
    },
  };
}

export function initialSpec(): CampaignDraftSpec {
  return { name: "", utm: { ...DEFAULT_UTM }, startPaused: true };
}

export const errorFor = (errors: FieldError[], path: string) =>
  errors.find((e) => e.path === path)?.message;
export const errorsUnder = (errors: FieldError[], prefix: string) =>
  errors.filter((e) => e.path === prefix || e.path.startsWith(prefix + ".") || e.path.startsWith(prefix + "["));
