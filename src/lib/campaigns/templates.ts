import type { CampaignDraftSpec, GoogleCampaignSpec, MetaCampaignSpec } from "./types";
import { DEFAULT_UTM } from "./utm";

export interface CampaignTemplate {
  key: string;
  name: string;
  description: string;
  platforms: ("META" | "GOOGLE")[];
  spec: Partial<CampaignDraftSpec>;
}

/** Account ids and creatives are empty on purpose: the wizard fills them in. */
function meta(over: Partial<MetaCampaignSpec>): MetaCampaignSpec {
  return {
    kind: "SALES_MANUAL",
    adAccountId: "",
    budget: { type: "DAILY", amount: 1000, level: "CBO" },
    bidStrategy: "LOWEST_COST",
    audience: { countries: ["IN"], ageMin: 18, ageMax: 65, genders: "all", advantagePlusAudience: true },
    placements: "AUTOMATIC",
    creatives: [],
    ...over,
  };
}

function google(over: Partial<GoogleCampaignSpec>): GoogleCampaignSpec {
  return {
    kind: "PMAX",
    adAccountId: "",
    budgetDaily: 1000,
    bidding: "MAXIMIZE_CONVERSION_VALUE",
    geoTargetIds: ["2356"],
    languageIds: ["1000", "1023"],
    ...over,
  };
}

export const CAMPAIGN_TEMPLATES: CampaignTemplate[] = [
  {
    key: "sale_launch",
    name: "Sale launch",
    description: "Push a sale on Meta and Google together with a fixed end date. Starts paused.",
    platforms: ["META", "GOOGLE"],
    spec: {
      template: "sale_launch",
      utm: DEFAULT_UTM,
      startPaused: true,
      meta: meta({ budget: { type: "DAILY", amount: 2000, level: "CBO" } }),
      google: google({ kind: "PMAX", budgetDaily: 1500 }),
    },
  },
  {
    key: "catalog_bestsellers",
    name: "Bestsellers catalog (Advantage+)",
    description: "Advantage+ shopping ads on your best-selling in-stock products from your Meta catalog.",
    platforms: ["META"],
    spec: {
      template: "catalog_bestsellers",
      utm: DEFAULT_UTM,
      startPaused: true,
      meta: meta({ kind: "ADVANTAGE_PLUS_SHOPPING", budget: { type: "DAILY", amount: 1500, level: "CBO" } }),
    },
  },
  {
    key: "always_on_pmax",
    name: "Always-on PMax with product set label",
    description: "Performance Max that only promotes products from one of your product sets (via a custom label).",
    platforms: ["GOOGLE"],
    spec: {
      template: "always_on_pmax",
      utm: DEFAULT_UTM,
      startPaused: true,
      google: google({
        kind: "PMAX",
        budgetDaily: 1000,
        customLabel: { slot: "custom_label_1", value: "" },
      }),
    },
  },
  {
    key: "brand_search_defence",
    name: "Brand search defence",
    description: "Protect your brand name on Google Search with exact-match keywords and a small budget.",
    platforms: ["GOOGLE"],
    spec: {
      template: "brand_search_defence",
      utm: DEFAULT_UTM,
      startPaused: true,
      google: google({
        kind: "SEARCH",
        budgetDaily: 300,
        bidding: "MAXIMIZE_CONVERSIONS",
        search: { finalUrl: "", keywords: [], negativeKeywords: [], headlines: [], descriptions: [] },
      }),
    },
  },
];
