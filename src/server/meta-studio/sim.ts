import type { ReachEstimate, TargetingOption, TargetingSearchType } from "@/lib/studio/meta-contract";

/** Realistic-looking fake targeting data for demo accounts. Pure, deterministic. */
const I = (id: string, name: string, size: number, path: string[]): TargetingOption => ({ id, name, type: "interests", audienceSize: size, path });
export const SIM_INTERESTS: TargetingOption[] = [
  I("6003139266461", "Online shopping", 180_000_000, ["Interests", "Shopping and fashion"]),
  I("6003107902433", "Fashion", 210_000_000, ["Interests", "Shopping and fashion"]),
  I("6003012297983", "Ethnic wear", 38_000_000, ["Interests", "Shopping and fashion", "Clothing"]),
  I("6003384248805", "Sarees", 24_000_000, ["Interests", "Shopping and fashion", "Clothing"]),
  I("6003348604581", "Streetwear", 9_500_000, ["Interests", "Shopping and fashion", "Clothing"]),
  I("6003195797498", "Sneakers", 31_000_000, ["Interests", "Shopping and fashion", "Shoes"]),
  I("6003277229371", "Skin care", 46_000_000, ["Interests", "Beauty"]),
  I("6003020834693", "Cosmetics", 52_000_000, ["Interests", "Beauty"]),
  I("6003397425735", "Ayurveda", 21_000_000, ["Interests", "Wellness"]),
  I("6003629266583", "Yoga", 64_000_000, ["Interests", "Fitness and wellness"]),
  I("6003384915422", "Physical fitness", 120_000_000, ["Interests", "Fitness and wellness"]),
  I("6003232518610", "Healthy eating", 33_000_000, ["Interests", "Food and drink"]),
  I("6003012297984", "Coffee", 41_000_000, ["Interests", "Food and drink"]),
  I("6003108903177", "Cricket", 260_000_000, ["Interests", "Sports and outdoors"]),
  I("6003139266462", "Bollywood music", 150_000_000, ["Interests", "Entertainment"]),
  I("6003195354800", "Smartphones", 140_000_000, ["Interests", "Technology"]),
  I("6003349442621", "Gadgets", 58_000_000, ["Interests", "Technology"]),
  I("6003115891594", "Jewellery", 62_000_000, ["Interests", "Shopping and fashion", "Jewellery"]),
  I("6003277229372", "Home decor", 27_000_000, ["Interests", "Home and garden"]),
  I("6003354322283", "Interior design", 19_000_000, ["Interests", "Home and garden"]),
  I("6003020834694", "Parenting", 72_000_000, ["Interests", "Family and relationships"]),
  I("6003384915423", "Pet care", 12_000_000, ["Interests", "Family and relationships"]),
  I("6003012297985", "Travel", 160_000_000, ["Interests", "Travel"]),
  I("6003397425736", "Weddings", 55_000_000, ["Interests", "Family and relationships"]),
];
const B = (id: string, name: string, size: number): TargetingOption => ({ id, name, type: "behaviors", audienceSize: size, path: ["Behaviours"] });
export const SIM_BEHAVIORS: TargetingOption[] = [
  B("6002714895372", "Engaged shoppers", 95_000_000),
  B("6004386044572", "Frequent travellers", 14_000_000),
  B("6071631541183", "Small business owners", 8_200_000),
  B("6015559470583", "Mobile device users: Android", 310_000_000),
  B("6004382299972", "Early technology adopters", 22_000_000),
  B("6019381687383", "Facebook page admins", 5_600_000),
];
const G = (key: string, name: string, geoType: "region" | "city", size: number): TargetingOption => ({ id: key, name, type: "geo", geoType, countryCode: "IN", audienceSize: size, path: ["India"] });
export const SIM_GEOS: TargetingOption[] = [
  G("1234", "Maharashtra", "region", 62_000_000), G("1235", "Karnataka", "region", 34_000_000), G("1236", "Delhi", "region", 24_000_000),
  G("1237", "Tamil Nadu", "region", 39_000_000), G("1238", "Gujarat", "region", 33_000_000), G("1239", "Uttar Pradesh", "region", 74_000_000),
  G("1240", "West Bengal", "region", 36_000_000), G("1241", "Telangana", "region", 24_000_000), G("1242", "Rajasthan", "region", 28_000_000),
  G("2001", "Mumbai", "city", 16_000_000), G("2002", "Bengaluru", "city", 11_000_000), G("2003", "New Delhi", "city", 14_000_000),
  G("2004", "Hyderabad", "city", 9_800_000), G("2005", "Chennai", "city", 8_600_000), G("2006", "Pune", "city", 6_200_000),
  G("2007", "Ahmedabad", "city", 5_900_000), G("2008", "Kolkata", "city", 9_100_000), G("2009", "Jaipur", "city", 3_700_000),
];
export const SIM_LANGUAGES: TargetingOption[] = [
  { id: "46", name: "English (India)", type: "languages", audienceSize: 190_000_000 },
  { id: "28", name: "Hindi", type: "languages", audienceSize: 290_000_000 },
  { id: "24", name: "Tamil", type: "languages", audienceSize: 40_000_000 },
  { id: "21", name: "Telugu", type: "languages", audienceSize: 38_000_000 },
  { id: "22", name: "Marathi", type: "languages", audienceSize: 30_000_000 },
  { id: "23", name: "Bengali", type: "languages", audienceSize: 27_000_000 },
  { id: "26", name: "Gujarati", type: "languages", audienceSize: 21_000_000 },
  { id: "25", name: "Kannada", type: "languages", audienceSize: 18_000_000 },
];
const D = (id: string, name: string, size: number): TargetingOption => ({ id, name, type: "demographics", audienceSize: size, path: ["Demographics"] });
export const SIM_DEMOGRAPHICS: TargetingOption[] = [
  D("6023005282983", "Parents with toddlers", 7_000_000), D("6023080302983", "Newly engaged (6 months)", 2_400_000), D("6018510000000", "College grads", 30_000_000),
];

export function simSearch(type: TargetingSearchType, q: string, limit = 25): TargetingOption[] {
  const pool = type === "interest" ? SIM_INTERESTS : type === "behavior" ? SIM_BEHAVIORS : type === "geo" ? SIM_GEOS : type === "language" ? SIM_LANGUAGES : SIM_DEMOGRAPHICS;
  const s = q.trim().toLowerCase();
  const hits = s ? pool.filter((o) => o.name.toLowerCase().includes(s) || (o.path ?? []).some((p) => p.toLowerCase().includes(s))) : pool;
  return [...hits].sort((a, b) => (b.audienceSize ?? 0) - (a.audienceSize ?? 0)).slice(0, limit);
}

const INDIA_FB_ADULTS = 380_000_000;
/** Rough, explainable reach estimate for demo accounts. */
export function simReach(t: Record<string, unknown>): ReachEstimate {
  let n = INDIA_FB_ADULTS;
  const min = Number(t.age_min ?? 18), max = Number(t.age_max ?? 65);
  n *= Math.max(0.05, (Math.min(65, max) - Math.max(18, min) + 1) / 48) ** 0.85;
  const genders = t.genders as number[] | undefined;
  if (genders && genders.length === 1) n *= genders[0] === 1 ? 0.3 : 0.7;
  const geo = (t.geo_locations ?? {}) as { regions?: unknown[]; cities?: unknown[] };
  const places = (geo.regions?.length ?? 0) + (geo.cities?.length ?? 0);
  if (places > 0) n *= Math.min(0.9, 0.09 * (geo.regions?.length ?? 0) + 0.035 * (geo.cities?.length ?? 0));
  const flex = (t.flexible_spec as { interests?: unknown[]; behaviors?: unknown[] }[] | undefined) ?? [];
  const picks = flex.reduce((a, f) => a + (f.interests?.length ?? 0) + (f.behaviors?.length ?? 0), 0);
  if (picks > 0) n *= Math.min(0.75, 0.22 + 0.09 * picks);
  const langs = (t.locales as unknown[] | undefined)?.length ?? 0;
  if (langs > 0) n *= Math.min(0.8, 0.3 + 0.1 * langs);
  const mid = Math.max(1000, Math.round(n / 1000) * 1000);
  const lower = Math.round(mid * 0.8), upper = Math.round(mid * 1.2);
  const tier = mid < 50_000 ? "TOO_NARROW" : mid > 20_000_000 ? "BROAD" : "IDEAL";
  return { usersLower: lower, usersUpper: upper, ready: true, tier, label: `${lower.toLocaleString("en-IN")} to ${upper.toLocaleString("en-IN")} people` };
}

/** Simulated lookalikes need a short wait so the "building" state and refresh are visible. */
export const SIM_LOOKALIKE_SECONDS = 90;
export function simLookalikeReady(createdAt: Date, now = new Date()): boolean {
  return now.getTime() - createdAt.getTime() >= SIM_LOOKALIKE_SECONDS * 1000;
}
/** About 1% of India's Meta users is 14 million. */
export function simLookalikeSize(ratioPct: number): number {
  return Math.round((ratioPct * 14_000_000 * 0.9) / 1000) * 1000;
}
export function fakeExternalId(prefix: string): string {
  const n = Math.floor(Math.random() * 9e11) + 1e11;
  return `demo-${prefix}-${n}`;
}
