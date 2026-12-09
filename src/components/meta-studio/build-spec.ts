import type { CampaignDraftSpec, CreativeSpec, MetaCampaignSpec, UtmTemplateSpec } from "@/lib/campaigns/types";
import { DEFAULT_UTM, metaUrlTags } from "@/lib/campaigns/utm";
import type { DaypartWindow, MetaAdvancedAdSetSpec, MetaConversionEvent, MetaOptimizationGoal, MetaPlacementList } from "@/lib/studio/meta-contract";

export type Objective = "SALES" | "LEADS" | "TRAFFIC" | "AWARENESS";
export type SalesType = "MANUAL" | "ADVANTAGE_PLUS" | "CATALOG";
export type BidStrategy = "LOWEST_COST" | "COST_CAP" | "BID_CAP" | "ROAS_FLOOR";

export interface BuilderForm {
  name: string;
  objective: Objective;
  salesType: SalesType;
  productSetId: string;
  budgetType: "DAILY" | "LIFETIME";
  budgetLevel: "CBO" | "ABO";
  budgetInr: number | null;
  bidStrategy: BidStrategy;
  bidCapInr: number | null;
  roasFloor: number | null;
  startDate: string; // yyyy-mm-dd (IST) or ""
  endDate: string;
  daypart: DaypartWindow[];
  attrClick: 1 | 7;
  attrView: 0 | 1;
  placementsAuto: boolean;
  placements: MetaPlacementList;
  ageMin: number;
  ageMax: number;
  genders: "all" | "male" | "female";
  advantagePlus: boolean;
  regions: { key: string; name: string }[];
  cities: { key: string; name: string; radiusKm?: number }[];
  interests: { id: string; name: string }[];
  behaviors: { id: string; name: string }[];
  languages: { id: number; name: string }[];
  includeIds: string[];
  excludeIds: string[];
  creatives: CreativeSpec[];
  dynamicCreative: boolean;
  utm: UtmTemplateSpec;
  pixelId: string;
  pageId: string;
  conversionEvent: MetaConversionEvent;
  frequencyCap: { maxImpressions: number; intervalDays: number } | null;
}

export const emptyBuilderForm = (pixelId = "", pageId = ""): BuilderForm => ({
  name: "", objective: "SALES", salesType: "MANUAL", productSetId: "", budgetType: "DAILY", budgetLevel: "CBO", budgetInr: 1000, bidStrategy: "LOWEST_COST", bidCapInr: null, roasFloor: null,
  startDate: "", endDate: "", daypart: [], attrClick: 7, attrView: 1, placementsAuto: true, placements: {},
  ageMin: 18, ageMax: 55, genders: "all", advantagePlus: true, regions: [], cities: [], interests: [], behaviors: [], languages: [], includeIds: [], excludeIds: [],
  creatives: [], dynamicCreative: false, utm: DEFAULT_UTM, pixelId, pageId, conversionEvent: "PURCHASE", frequencyCap: null,
});

export function goalFor(o: Objective): MetaOptimizationGoal {
  return o === "SALES" ? "OFFSITE_CONVERSIONS" : o === "LEADS" ? "OFFSITE_CONVERSIONS" : o === "TRAFFIC" ? "LANDING_PAGE_VIEWS" : "REACH";
}

/** IST midnight / end-of-day as ISO. */
const istStart = (d: string) => `${d}T00:00:00+05:30`;
const istEnd = (d: string) => `${d}T23:59:59+05:30`;

function hasAny(p: MetaPlacementList): boolean {
  return Object.values(p).some((v) => Array.isArray(v) && v.length > 0);
}

/** Turns the friendly form into the saved draft spec. Always paused unless `live` is passed after typing LAUNCH. */
export function buildDraftSpec(f: BuilderForm, adAccountId: string, opts: { live?: boolean } = {}): CampaignDraftSpec {
  const kind: MetaCampaignSpec["kind"] = f.objective !== "SALES" ? "SALES_MANUAL" : f.salesType === "CATALOG" ? "CATALOG_SALES" : f.salesType === "ADVANTAGE_PLUS" ? "ADVANTAGE_PLUS_SHOPPING" : "SALES_MANUAL";
  const manualPlacements = !f.placementsAuto && hasAny(f.placements);
  const advanced: MetaAdvancedAdSetSpec = {
    optimizationGoal: goalFor(f.objective),
    conversionEvent: f.objective === "LEADS" ? "LEAD" : f.objective === "SALES" ? f.conversionEvent : undefined,
    attributionWindow: { click: f.attrClick, view: f.attrView },
    bid: { strategy: f.bidStrategy, ...(f.bidCapInr ? { capInr: f.bidCapInr } : {}), ...(f.roasFloor ? { roasFloor: f.roasFloor } : {}) },
    ...(manualPlacements ? { placements: f.placements } : {}),
    ...(f.daypart.length ? { schedule: f.daypart } : {}),
    ...(f.includeIds.length ? { includeAudienceIds: f.includeIds } : {}),
    ...(f.excludeIds.length ? { excludeAudienceIds: f.excludeIds } : {}),
    ...(f.interests.length ? { interests: f.interests } : {}),
    ...(f.behaviors.length ? { behaviors: f.behaviors } : {}),
    ...(f.regions.length ? { regions: f.regions } : {}),
    ...(f.cities.length ? { cities: f.cities } : {}),
    ...(f.languages.length ? { languages: f.languages } : {}),
    dynamicCreative: f.dynamicCreative,
    advantagePlusAudience: f.advantagePlus,
    ...(f.objective === "AWARENESS" && f.frequencyCap ? { frequencyCap: f.frequencyCap } : {}),
    urlTags: metaUrlTags(f.utm),
  };
  const bidAmount = f.bidStrategy === "COST_CAP" || f.bidStrategy === "BID_CAP" ? f.bidCapInr ?? undefined : undefined;
  const meta: MetaCampaignSpec = {
    kind, adAccountId,
    budget: { type: f.budgetType, amount: f.budgetInr ?? 0, level: f.budgetLevel },
    bidStrategy: f.bidStrategy === "BID_CAP" ? "COST_CAP" : f.bidStrategy,
    ...(bidAmount ? { bidAmount } : {}),
    ...(f.bidStrategy === "ROAS_FLOOR" && f.roasFloor ? { targetRoas: f.roasFloor } : {}),
    ...(f.startDate ? { startTime: istStart(f.startDate) } : {}),
    ...(f.endDate ? { endTime: istEnd(f.endDate) } : {}),
    audience: { countries: ["IN"], regions: f.regions.map((r) => r.name), ageMin: f.ageMin, ageMax: f.ageMax, genders: f.genders, advantagePlusAudience: f.advantagePlus },
    placements: manualPlacements ? { facebook: !!f.placements.facebook?.length, instagram: !!(f.placements.instagram?.length) } : "AUTOMATIC",
    ...(f.salesType === "CATALOG" || f.salesType === "ADVANTAGE_PLUS" ? (f.productSetId ? { productSetId: f.productSetId } : {}) : {}),
    creatives: f.creatives,
    ...(f.pageId ? { pageId: f.pageId } : {}),
    ...(f.pixelId ? { pixelId: f.pixelId } : {}),
    advanced,
  };
  return { name: f.name.trim() || "Untitled Meta campaign", utm: f.utm, startPaused: !opts.live, meta };
}

/** Friendly advisory notes shown live. They never block saving. */
export function advisoryWarnings(f: BuilderForm): string[] {
  const w: string[] = [];
  if (f.objective !== "SALES") w.push("Leads, Traffic and Awareness are saved with the right goal, but AdPilot still creates the campaign on Meta as a Sales campaign for now.");
  if (f.daypart.length && f.budgetType !== "LIFETIME") w.push("Showing ads only at certain hours needs a lifetime budget on Meta. Switch the budget to lifetime.");
  if (f.budgetType === "LIFETIME" && !f.endDate) w.push("A lifetime budget needs an end date.");
  if (f.bidStrategy === "COST_CAP" && !f.bidCapInr) w.push("Enter the most you want to pay for one purchase.");
  if (f.bidStrategy === "BID_CAP" && !f.bidCapInr) w.push("Enter the highest bid you are willing to place.");
  if (f.bidStrategy === "ROAS_FLOOR" && !f.roasFloor) w.push("Enter the lowest return you will accept, like 2.5 (Rs 2.50 back for every Rs 1).");
  if (f.salesType === "CATALOG" && f.objective === "SALES" && !f.productSetId) w.push("Choose the product set to advertise.");
  if (f.objective === "SALES" && !f.pixelId) w.push("No Meta Pixel is set. Meta cannot count purchases without it.");
  if (f.advantagePlus && (f.interests.length || f.behaviors.length)) w.push("Advantage+ lets Meta widen your audience, so interests are treated as hints, not limits.");
  if (f.ageMin > f.ageMax) w.push("The youngest age is above the oldest age.");
  if (f.includeIds.some((i) => f.excludeIds.includes(i))) w.push("An audience is both included and excluded. Remove it from one list.");
  if (f.creatives.length === 0) w.push("Add at least one ad from your Creatives library.");
  if (f.budgetInr !== null && f.budgetType === "DAILY" && f.budgetInr < 50) w.push("Daily budget must be at least Rs 50.");
  return w;
}
