import { z } from "zod";
import type { CampaignDraftSpec, GoogleCampaignSpec, MetaCampaignSpec } from "./types";

/** Hard ceiling for any single daily budget (rupees). Override with env MAX_DAILY_BUDGET_INR. */
export const DEFAULT_MAX_DAILY_BUDGET_INR = 100_000;
/** A single change that raises a budget by more than this % needs explicit confirmation. */
export const MAX_AUTO_BUDGET_INCREASE_PCT = 50;
export const META_MIN_DAILY_BUDGET_INR = 50;
export const GOOGLE_MIN_DAILY_BUDGET_INR = 10;

export function maxDailyBudgetInr(): number {
  const raw = typeof process !== "undefined" ? process.env.MAX_DAILY_BUDGET_INR : undefined;
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_DAILY_BUDGET_INR;
}

export const LIMITS = {
  name: 100,
  metaPrimaryText: 2000,
  metaHeadline: 255,
  metaDescription: 255,
  pmaxHeadline: 30,
  pmaxLongHeadline: 90,
  pmaxDescription: 90,
  pmaxShortDescription: 60,
  pmaxBusinessName: 25,
  searchHeadline: 30,
  searchDescription: 90,
  keyword: 80,
} as const;

export const META_CTAS = [
  "SHOP_NOW", "LEARN_MORE", "BUY_NOW", "ORDER_NOW", "GET_OFFER", "SIGN_UP", "BOOK_TRAVEL",
  "CONTACT_US", "GET_QUOTE", "SUBSCRIBE", "WATCH_MORE", "SEE_MORE", "NO_BUTTON",
] as const;

const money = z.number().finite().positive();
const httpUrl = z
  .string()
  .max(2000)
  .refine((u) => {
    try {
      const p = new URL(u);
      return p.protocol === "http:" || p.protocol === "https:";
    } catch {
      return false;
    }
  }, "Enter a full link starting with https://");
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Enter a valid date");
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");
const textList = (label: string, min: number, max: number, len: number) =>
  z
    .array(z.string().trim().min(1, `${label} cannot be empty`).max(len, `Keep each ${label} to ${len} characters or fewer`))
    .min(min, `Add at least ${min} ${label}s`)
    .max(max, `Use at most ${max} ${label}s`);

export const utmSchema = z.object({
  source: z.string().min(1).max(200),
  medium: z.string().min(1).max(200),
  campaign: z.string().min(1).max(200),
  content: z.string().max(200),
  term: z.string().max(200).optional(),
});

export const creativeSchema = z.object({
  assetId: z.string().min(1, "Pick an image or video"),
  name: z.string().max(LIMITS.name).optional(),
  primaryText: z.string().trim().min(1, "Add the main ad text").max(LIMITS.metaPrimaryText),
  headline: z.string().trim().min(1, "Add a headline").max(LIMITS.metaHeadline),
  description: z.string().max(LIMITS.metaDescription).optional(),
  cta: z.enum(META_CTAS),
  landingUrl: httpUrl,
});

const audienceSchema = z
  .object({
    countries: z.array(z.string().length(2)).min(1),
    regions: z.array(z.string().min(1)).optional(),
    ageMin: z.number().int().min(18).max(65),
    ageMax: z.number().int().min(18).max(65),
    genders: z.enum(["all", "male", "female"]),
    advantagePlusAudience: z.boolean(),
  })
  .refine((a) => a.ageMin <= a.ageMax, { path: ["ageMax"], message: "Maximum age must be at least the minimum age" });

const metaSchema = z
  .object({
    kind: z.enum(["SALES_MANUAL", "ADVANTAGE_PLUS_SHOPPING", "CATALOG_SALES"]),
    adAccountId: z.string().min(1, "Choose a Meta ad account"),
    budget: z.object({
      type: z.enum(["DAILY", "LIFETIME"]),
      amount: money,
      level: z.enum(["CBO", "ABO"]),
    }),
    bidStrategy: z.enum(["LOWEST_COST", "COST_CAP", "ROAS_FLOOR"]),
    bidAmount: money.optional(),
    targetRoas: money.optional(),
    startTime: isoDate.optional(),
    endTime: isoDate.optional(),
    audience: audienceSchema,
    placements: z.union([z.literal("AUTOMATIC"), z.object({ facebook: z.boolean(), instagram: z.boolean() })]),
    productSetId: z.string().min(1).optional(),
    creatives: z.array(creativeSchema).min(1, "Add at least one creative").max(50),
    pageId: z.string().optional(),
    instagramActorId: z.string().optional(),
    pixelId: z.string().optional(),
    // Ad Studio options (targeting, bids, schedule, placements...) are checked by the studio before publish; keep them through re-parse.
    advanced: z.custom<NonNullable<MetaCampaignSpec["advanced"]>>((v) => v === undefined || (typeof v === "object" && v !== null)).optional(),
  })
  .superRefine((m, ctx) => {
    const add = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const b = m.budget;
    const start = m.startTime ? Date.parse(m.startTime) : undefined;
    const end = m.endTime ? Date.parse(m.endTime) : undefined;
    if (start !== undefined && end !== undefined && end <= start) add(["endTime"], "End time must be after the start time");
    if (b.type === "LIFETIME" && !m.endTime) add(["endTime"], "A lifetime budget needs an end date");
    const max = maxDailyBudgetInr();
    if (b.type === "DAILY") {
      if (b.amount < META_MIN_DAILY_BUDGET_INR) add(["budget", "amount"], `Daily budget must be at least ₹${META_MIN_DAILY_BUDGET_INR}`);
      if (b.amount > max) add(["budget", "amount"], `Daily budget cannot be more than ₹${max.toLocaleString("en-IN")} (safety limit)`);
    } else {
      const days = end !== undefined ? Math.max(1, Math.ceil((end - (start ?? Date.now())) / 86_400_000)) : 1;
      if (b.amount / days < META_MIN_DAILY_BUDGET_INR) add(["budget", "amount"], `Lifetime budget works out below ₹${META_MIN_DAILY_BUDGET_INR} a day`);
      if (b.amount / days > max) add(["budget", "amount"], `Lifetime budget works out above the ₹${max.toLocaleString("en-IN")} a day safety limit`);
    }
    if (m.bidStrategy === "COST_CAP" && m.bidAmount === undefined) add(["bidAmount"], "Enter the cost cap per purchase");
    if (m.bidStrategy === "ROAS_FLOOR" && m.targetRoas === undefined) add(["targetRoas"], "Enter the minimum ROAS");
    if (m.kind === "CATALOG_SALES" && !m.productSetId) add(["productSetId"], "Choose the product set to advertise");
  });

const pmaxSchema = z.object({
  assetGroupName: z.string().trim().min(1).max(LIMITS.name),
  businessName: z.string().trim().min(1, "Add your business name").max(LIMITS.pmaxBusinessName, `Business name can be ${LIMITS.pmaxBusinessName} characters at most`),
  finalUrl: httpUrl,
  headlines: textList("headline", 3, 15, LIMITS.pmaxHeadline),
  longHeadlines: textList("long headline", 1, 5, LIMITS.pmaxLongHeadline),
  descriptions: textList("description", 2, 5, LIMITS.pmaxDescription),
  imageAssetIds: z.array(z.string().min(1)).min(1, "Add at least one image").max(20),
  logoAssetId: z.string().optional(),
  youtubeVideoIds: z.array(z.string().min(1)).max(5).optional(),
  cta: z.string().optional(),
});

const searchSchema = z.object({
  finalUrl: httpUrl,
  keywords: z
    .array(z.object({ text: z.string().trim().min(1).max(LIMITS.keyword), match: z.enum(["BROAD", "PHRASE", "EXACT"]) }))
    .min(1, "Add at least one keyword")
    .max(500),
  negativeKeywords: z.array(z.string().trim().min(1).max(LIMITS.keyword)).max(500).optional(),
  headlines: textList("headline", 3, 15, LIMITS.searchHeadline),
  descriptions: textList("description", 2, 4, LIMITS.searchDescription),
});

const googleSchema = z
  .object({
    kind: z.enum(["PMAX", "SHOPPING", "SEARCH"]),
    adAccountId: z.string().min(1, "Choose a Google Ads account"),
    merchantCenterId: z.string().optional(),
    budgetDaily: money,
    bidding: z.enum(["MAXIMIZE_CONVERSION_VALUE", "TARGET_ROAS", "MAXIMIZE_CONVERSIONS", "TARGET_CPA", "MANUAL_CPC"]),
    targetRoas: money.optional(),
    targetCpa: money.optional(),
    startDate: ymd.optional(),
    endDate: ymd.optional(),
    geoTargetIds: z.array(z.string().regex(/^\d+$/)).min(1, "Choose at least one location"),
    languageIds: z.array(z.string().regex(/^\d+$/)).min(1),
    customLabel: z
      .object({
        slot: z.enum(["custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4"]),
        value: z.string().min(1).max(100),
      })
      .optional(),
    shoppingPriority: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    pmax: pmaxSchema.optional(),
    search: searchSchema.optional(),
    // Studio advanced specs are validated by the studio actions (and validateOnly) before publish; keep them through re-parse.
    searchAdvanced: z.custom<NonNullable<GoogleCampaignSpec["searchAdvanced"]>>((v) => v === undefined || (typeof v === "object" && v !== null)).optional(),
    pmaxAdvanced: z.custom<NonNullable<GoogleCampaignSpec["pmaxAdvanced"]>>((v) => v === undefined || (typeof v === "object" && v !== null)).optional(),
    shoppingAdvanced: z.custom<NonNullable<GoogleCampaignSpec["shoppingAdvanced"]>>((v) => v === undefined || (typeof v === "object" && v !== null)).optional(),
  })
  .superRefine((g, ctx) => {
    const add = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const max = maxDailyBudgetInr();
    if (g.budgetDaily < GOOGLE_MIN_DAILY_BUDGET_INR) add(["budgetDaily"], `Daily budget must be at least ₹${GOOGLE_MIN_DAILY_BUDGET_INR}`);
    if (g.budgetDaily > max) add(["budgetDaily"], `Daily budget cannot be more than ₹${max.toLocaleString("en-IN")} (safety limit)`);
    if (g.startDate && g.endDate && g.endDate < g.startDate) add(["endDate"], "End date must be on or after the start date");
    if (g.bidding === "TARGET_ROAS" && g.targetRoas === undefined) add(["targetRoas"], "Enter your target ROAS");
    if (g.bidding === "TARGET_CPA" && g.targetCpa === undefined) add(["targetCpa"], "Enter your target cost per purchase");
    if (g.kind === "PMAX" && !g.pmax) add(["pmax"], "Fill in the Performance Max ad details");
    if (g.kind === "SEARCH" && !g.search) add(["search"], "Fill in the Search ad details");
    if (g.kind === "SHOPPING" && !g.merchantCenterId) add(["merchantCenterId"], "Choose a Merchant Center account");
    if (g.kind === "PMAX" && g.pmax && g.pmax.descriptions[0] && g.pmax.descriptions[0].length > LIMITS.pmaxShortDescription) {
      add(["pmax", "descriptions", 0], `The first description must be ${LIMITS.pmaxShortDescription} characters or fewer`);
    }
  });

export const campaignDraftSchema = z
  .object({
    name: z.string().trim().min(1, "Give the campaign a name").max(LIMITS.name),
    template: z.string().max(100).optional(),
    utm: utmSchema,
    startPaused: z.boolean(),
    meta: metaSchema.optional(),
    google: googleSchema.optional(),
  })
  .refine((s) => s.meta || s.google, { path: ["meta"], message: "Choose at least one platform (Meta or Google)" });

export type ParseDraftResult =
  | { ok: true; spec: CampaignDraftSpec }
  | { ok: false; errors: { path: string; message: string }[] };

export function parseDraftSpec(input: unknown): ParseDraftResult {
  const r = campaignDraftSchema.safeParse(input);
  if (r.success) return { ok: true, spec: r.data as CampaignDraftSpec };
  return {
    ok: false,
    errors: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
}
