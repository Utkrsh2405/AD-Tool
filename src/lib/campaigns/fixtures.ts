import type { CampaignDraftSpec } from "./types";
import { DEFAULT_UTM } from "./utm";

/** Test fixture: a fully valid two-platform draft. Not imported by app code. */
export function validSpec(): CampaignDraftSpec {
  return {
    name: "Diwali sale",
    utm: DEFAULT_UTM,
    startPaused: true,
    meta: {
      kind: "SALES_MANUAL",
      adAccountId: "acc_meta",
      budget: { type: "DAILY", amount: 1000, level: "CBO" },
      bidStrategy: "LOWEST_COST",
      audience: { countries: ["IN"], ageMin: 18, ageMax: 65, genders: "all", advantagePlusAudience: true },
      placements: "AUTOMATIC",
      creatives: [
        { assetId: "a1", primaryText: "Festive offers", headline: "Up to 30% off", cta: "SHOP_NOW", landingUrl: "https://shop.in/sale" },
      ],
    },
    google: {
      kind: "PMAX",
      adAccountId: "acc_google",
      budgetDaily: 800,
      bidding: "MAXIMIZE_CONVERSION_VALUE",
      geoTargetIds: ["2356"],
      languageIds: ["1000"],
      pmax: {
        assetGroupName: "Main",
        businessName: "Ranger",
        finalUrl: "https://shop.in",
        headlines: ["One", "Two", "Three"],
        longHeadlines: ["A long headline for the sale"],
        descriptions: ["Short description", "Another description for the ad"],
        imageAssetIds: ["a1"],
      },
    },
  };
}
