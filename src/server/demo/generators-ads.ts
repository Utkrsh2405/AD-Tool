/** Pure demo ad-account structure: campaigns, ad sets, ads. Insights live in generators-insights.ts. */
import { DEMO_DAYS, festiveCenter } from "./generators-core";

export type AdKind = "IMAGE" | "VIDEO" | "CAROUSEL" | "CATALOG";

export interface AdSpec {
  extId: string;
  creativeExtId: string;
  name: string;
  kind: AdKind;
  headline: string;
  primaryText: string;
  cta: string;
  landing: string;
  fatigue: boolean;
}

export interface AdSetSpec {
  extId: string;
  name: string;
  share: number;
  /** Multiplier on the campaign's base ROAS. 0 = never converts (wasted spend). */
  roas: number;
  budget: number | null;
  status: "ACTIVE" | "PAUSED";
  optimizationGoal: string;
  ads: AdSpec[];
}

export interface CampaignSpec {
  key: string;
  extId: string;
  platform: "META" | "GOOGLE";
  name: string;
  objective: string;
  channelType: string | null;
  status: "ACTIVE" | "PAUSED";
  budgetLevel: "CBO" | "ABO";
  budget: number | null;
  bidStrategy: string;
  targetRoas: number | null;
  dailySpend: number;
  baseRoas: number;
  cpm: number;
  ctr: number;
  aov: number;
  /** Day indexes inside the 90-day window the campaign was live. */
  from: number;
  to: number;
  adSets: AdSetSpec[];
}

interface SetDef { name: string; share: number; roas: number; budget?: number; fatigue?: boolean }
interface CampDef {
  key: string; platform: "META" | "GOOGLE"; name: string; objective: string; channelType?: string; status?: "ACTIVE" | "PAUSED";
  level: "CBO" | "ABO"; spend: number; roas: number; cpm: number; ctr: number; aov?: number; bid: string; targetRoas?: number;
  from?: number; to?: number; kind: AdKind; coll: string; sets: SetDef[];
}

const HEADLINES = ["New festive collection", "Flat 20% off this week", "Loved by 50,000+ customers", "Free shipping above Rs 999", "Cash on delivery available", "Back in stock: bestsellers"];
const TEXTS = [
  "Designed in India, made to last. Shop the season's favourites with easy 7-day returns.",
  "Your next favourite outfit is a tap away. Cash on delivery and fast shipping across India.",
  "Fresh arrivals every week. Limited stock on bestsellers, so grab yours before they sell out.",
];

const C = festiveCenter(DEMO_DAYS);

const DEFS: CampDef[] = [
  { key: "m1", platform: "META", name: "ASC | Prospecting | All Products", objective: "OUTCOME_SALES", level: "CBO", spend: 6000, roas: 3.2, cpm: 190, ctr: 1.3, bid: "LOWEST_COST", kind: "IMAGE", coll: "bestsellers",
    sets: [{ name: "Advantage+ Broad 18-45", share: 0.6, roas: 1.05 }, { name: "Advantage+ Lookalike 2%", share: 0.4, roas: 0.95 }] },
  { key: "m2", platform: "META", name: "Prospecting | Broad | Kurta Sets", objective: "OUTCOME_SALES", level: "ABO", spend: 3500, roas: 2.5, cpm: 210, ctr: 1.2, bid: "LOWEST_COST", kind: "VIDEO", coll: "ethnic-wear",
    sets: [{ name: "Broad Women 25-44", share: 0.5, roas: 1.15, budget: 1750 }, { name: "Interest: Ethnic Wear Lovers", share: 0.5, roas: 0.5, budget: 1750 }] },
  { key: "m3", platform: "META", name: "Prospecting | Interest | Sneakers", objective: "OUTCOME_SALES", level: "ABO", spend: 2200, roas: 2.2, cpm: 230, ctr: 1.1, bid: "LOWEST_COST", kind: "IMAGE", coll: "footwear",
    sets: [{ name: "Sneakerheads 18-34", share: 0.5, roas: 0.5, budget: 1100 }, { name: "Lookalike Purchasers 1%", share: 0.5, roas: 1.3, budget: 1100 }] },
  { key: "m4", platform: "META", name: "Retargeting | Cart Abandoners 7d", objective: "OUTCOME_SALES", level: "ABO", spend: 1800, roas: 4.3, cpm: 260, ctr: 1.9, bid: "LOWEST_COST", kind: "CAROUSEL", coll: "new-arrivals",
    sets: [{ name: "Added to Cart 7d", share: 0.6, roas: 1.1, budget: 1100 }, { name: "Initiated Checkout 14d", share: 0.4, roas: 1.0, budget: 700 }] },
  { key: "m5", platform: "META", name: "Retargeting | Site Visitors 30d", objective: "OUTCOME_SALES", level: "ABO", spend: 1400, roas: 3.3, cpm: 240, ctr: 1.6, bid: "LOWEST_COST", kind: "IMAGE", coll: "bestsellers",
    sets: [{ name: "All Visitors 30d", share: 1, roas: 1, budget: 1400, fatigue: true }] },
  { key: "m6", platform: "META", name: "Brand Awareness | Reach | Festive", objective: "OUTCOME_AWARENESS", level: "CBO", spend: 2200, roas: 0.5, cpm: 70, ctr: 0.6, bid: "LOWEST_COST", kind: "VIDEO", coll: "new-arrivals",
    sets: [{ name: "Metro Cities 18-44", share: 1, roas: 1 }] },
  { key: "m7", platform: "META", name: "Catalog DPA | Bestsellers", objective: "OUTCOME_SALES", level: "CBO", spend: 2600, roas: 3.8, cpm: 220, ctr: 1.7, bid: "LOWEST_COST", kind: "CATALOG", coll: "bestsellers",
    sets: [{ name: "Dynamic Ads - Broad", share: 0.6, roas: 1 }, { name: "Dynamic Ads - Viewed Not Bought", share: 0.4, roas: 1.2 }] },
  { key: "m8", platform: "META", name: "Retention | Existing Customers | Repeat", objective: "OUTCOME_SALES", level: "ABO", spend: 700, roas: 5, cpm: 280, ctr: 2.1, bid: "LOWEST_COST", kind: "IMAGE", coll: "new-arrivals",
    sets: [{ name: "Past Buyers 180d", share: 1, roas: 1, budget: 700 }] },
  { key: "m9", platform: "META", name: "Prospecting | Reels Test | Sarees", objective: "OUTCOME_SALES", level: "CBO", spend: 1500, roas: 1.9, cpm: 200, ctr: 1.0, bid: "LOWEST_COST", status: "PAUSED", from: 8, to: DEMO_DAYS - 14, kind: "VIDEO", coll: "ethnic-wear",
    sets: [{ name: "Reels - Saree Lovers", share: 0.5, roas: 1.1 }, { name: "Reels - Wedding Shoppers", share: 0.5, roas: 0 }] },
  { key: "m10", platform: "META", name: "Festive Sale | Diwali Blast", objective: "OUTCOME_SALES", level: "CBO", spend: 4500, roas: 3.0, cpm: 250, ctr: 1.5, bid: "LOWEST_COST", status: "PAUSED", from: C - 8, to: C + 4, kind: "IMAGE", coll: "sale",
    sets: [{ name: "Festive Broad", share: 0.6, roas: 1.1 }, { name: "Festive Retarget", share: 0.4, roas: 1.3 }] },
  { key: "g1", platform: "GOOGLE", name: "PMax | All Products | India", objective: "PMAX", channelType: "PERFORMANCE_MAX", level: "CBO", spend: 3800, roas: 3.6, cpm: 120, ctr: 1.8, bid: "MAXIMIZE_CONVERSION_VALUE", targetRoas: 3, kind: "IMAGE", coll: "bestsellers",
    sets: [{ name: "Asset Group - Ethnic", share: 0.55, roas: 1.05 }, { name: "Asset Group - Western", share: 0.45, roas: 0.95 }] },
  { key: "g2", platform: "GOOGLE", name: "Shopping | Bestsellers", objective: "SHOPPING", channelType: "SHOPPING", level: "CBO", spend: 1800, roas: 3, cpm: 90, ctr: 1.1, bid: "MAXIMIZE_CLICKS", kind: "CATALOG", coll: "bestsellers",
    sets: [{ name: "Bestsellers - All Products", share: 1, roas: 1 }] },
  { key: "g3", platform: "GOOGLE", name: "Search | Brand", objective: "SEARCH", channelType: "SEARCH", level: "CBO", spend: 700, roas: 7.5, cpm: 300, ctr: 8, bid: "TARGET_IMPRESSION_SHARE", kind: "IMAGE", coll: "new-arrivals",
    sets: [{ name: "Brand Keywords", share: 1, roas: 1 }] },
  { key: "g4", platform: "GOOGLE", name: "Search | Non-Brand | Kurta & Sarees", objective: "SEARCH", channelType: "SEARCH", level: "CBO", spend: 1400, roas: 1.5, cpm: 350, ctr: 3.2, bid: "MAXIMIZE_CONVERSIONS", kind: "IMAGE", coll: "ethnic-wear",
    sets: [{ name: "Kurta Keywords", share: 0.5, roas: 0.9 }, { name: "Saree Keywords", share: 0.5, roas: 1.2 }] },
];

/** Builds the full ad structure. External ids are stable ("demo-..."). */
export function buildAdStructure(): CampaignSpec[] {
  const SC = 1.25; // overall spend level, tuned so blended ROAS looks like a healthy D2C brand
  const money = (n: number) => Math.round((n * SC) / 50) * 50;
  let sN = 0;
  let aN = 0;
  return DEFS.map((d, ci) => {
    const pfx = d.platform === "META" ? "m" : "g";
    const landing = `https://demo-store.myshopify.com/collections/${d.coll}`;
    const adSets: AdSetSpec[] = d.sets.map((s, si) => {
      sN++;
      const ads: AdSpec[] = [0, 1].map((k) => {
        aN++;
        return {
          extId: `demo-${pfx}a-${aN}`, creativeExtId: `demo-${pfx}cr-${aN}`,
          name: `${s.name} - Creative ${String.fromCharCode(65 + k)}`,
          kind: d.kind, headline: HEADLINES[(aN + k) % HEADLINES.length], primaryText: TEXTS[aN % TEXTS.length], cta: "SHOP_NOW",
          landing, fatigue: !!s.fatigue || (d.key === "m2" && si === 0 && k === 1),
        };
      });
      return {
        extId: `demo-${pfx}s-${sN}`, name: s.name, share: s.share, roas: s.roas,
        budget: d.level === "ABO" && s.budget ? money(s.budget) : null, status: "ACTIVE",
        optimizationGoal: d.platform === "META" ? "OFFSITE_CONVERSIONS" : "CONVERSION_VALUE", ads,
      };
    });
    return {
      key: d.key, extId: `demo-${pfx}c-${ci + 1}`, platform: d.platform, name: d.name, objective: d.objective,
      channelType: d.channelType ?? null, status: d.status ?? "ACTIVE", budgetLevel: d.level,
      budget: d.level === "CBO" ? money(d.spend) : null, bidStrategy: d.bid, targetRoas: d.targetRoas ?? null,
      dailySpend: money(d.spend), baseRoas: d.roas, cpm: d.cpm, ctr: d.ctr, aov: d.aov ?? 2300,
      from: d.from ?? 0, to: d.to ?? DEMO_DAYS - 1, adSets,
    };
  });
}

/** Campaign names used as utm_campaign on orders. */
export function utmPool(specs: CampaignSpec[]): { facebook: string[]; google: string[] } {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return {
    facebook: specs.filter((c) => c.platform === "META").map((c) => slug(c.name)),
    google: specs.filter((c) => c.platform === "GOOGLE").map((c) => slug(c.name)),
  };
}
