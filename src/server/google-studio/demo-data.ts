/** Deterministic simulated data for demo accounts. Nothing here talks to Google. */
import type { GeoSuggestion, GoogleUserListItem, KeywordIdea, KeywordIdeasInput, MerchantProductItem, SearchCampaignAdvancedSpec, SearchPreviewResult } from "@/lib/studio/google-contract";
import { rsaStrength } from "./pure";

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const SUFFIX = ["online", "price", "for men", "for women", "near me", "best", "offers", "cod", "under 999", "new arrivals", "combo", "sale"];

export function demoKeywordIdeas(input: KeywordIdeasInput): KeywordIdea[] {
  const seeds = input.seeds.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (input.url && seeds.length === 0) {
    try { seeds.push(new URL(input.url).hostname.replace(/^www\./, "").split(".")[0]!); } catch { /* ignore */ }
  }
  const out: KeywordIdea[] = [];
  const seen = new Set<string>();
  for (const seed of seeds.slice(0, 10)) {
    for (const sfx of ["", ...SUFFIX]) {
      const text = `${seed} ${sfx}`.trim();
      if (seen.has(text)) continue;
      seen.add(text);
      const h = hashStr(text);
      const vol = Math.round((200 + (h % 48000)) / (sfx ? 2 : 1) / 10) * 10;
      const low = 4 + (h % 25);
      out.push({ text, avgMonthlySearches: vol, competition: (["LOW", "MEDIUM", "HIGH"] as const)[h % 3]!, lowBidInr: low, highBidInr: low + 6 + (h % 40) });
    }
  }
  return out.slice(0, input.limit ?? 60);
}

const PLACES: GeoSuggestion[] = [
  { id: "1007768", name: "Maharashtra", canonicalName: "Maharashtra, India", type: "State" },
  { id: "1007788", name: "Karnataka", canonicalName: "Karnataka, India", type: "State" },
  { id: "1007801", name: "Delhi", canonicalName: "Delhi, India", type: "State" },
  { id: "1007761", name: "Tamil Nadu", canonicalName: "Tamil Nadu, India", type: "State" },
  { id: "1007740", name: "Gujarat", canonicalName: "Gujarat, India", type: "State" },
  { id: "1007810", name: "Mumbai", canonicalName: "Mumbai, Maharashtra, India", type: "City" },
  { id: "1007811", name: "Bengaluru", canonicalName: "Bengaluru, Karnataka, India", type: "City" },
  { id: "1007812", name: "Hyderabad", canonicalName: "Hyderabad, Telangana, India", type: "City" },
  { id: "1007813", name: "Pune", canonicalName: "Pune, Maharashtra, India", type: "City" },
  { id: "1007814", name: "Chennai", canonicalName: "Chennai, Tamil Nadu, India", type: "City" },
  { id: "1007815", name: "Jaipur", canonicalName: "Jaipur, Rajasthan, India", type: "City" },
];
export const demoGeo = (q: string): GeoSuggestion[] => PLACES.filter((p) => p.canonicalName.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);

export function demoUserLists(): GoogleUserListItem[] {
  return [
    { userListId: "demo-ul-1", name: "All website visitors (30 days)", kind: "WEBSITE_VISITORS", sizeSearch: 4200, sizeDisplay: 5100, status: "OPEN", ready: true },
    { userListId: "demo-ul-2", name: "Past customers", kind: "CUSTOMER_MATCH", sizeSearch: 1800, sizeDisplay: 2100, status: "OPEN", ready: true },
  ];
}

export function demoMerchantItems(): MerchantProductItem[] {
  const names = ["Trail Runner Shoes", "Everyday Tote", "Cotton Kurta", "Steel Bottle", "Linen Shirt", "Yoga Mat", "Leather Wallet", "Denim Jacket"];
  return names.map((name, i) => {
    const h = hashStr(name) % 10;
    const status = h < 7 ? "APPROVED" : h < 9 ? "PENDING" : "DISAPPROVED";
    return {
      offerId: `RNG-${100 + i}`, name, title: name, availability: "in_stock", priceInr: 499 + i * 350, status,
      issues: status === "DISAPPROVED" ? [{ code: "image_link_broken", description: "The product image could not be loaded.", severity: "ERROR" as const }] : [],
    };
  });
}

/** Simulated validateOnly preview from the spec itself. */
export function demoPreview(spec: SearchCampaignAdvancedSpec): SearchPreviewResult {
  const kw = spec.groups.reduce((n, g) => n + g.keywords.length, 0);
  const errors: { path?: string; message: string }[] = [];
  if (!spec.groups.length) errors.push({ path: "groups", message: "Add at least one keyword group." });
  spec.groups.forEach((g, i) => {
    if (!g.keywords.length) errors.push({ path: `groups.${i}`, message: `"${g.name}" has no keywords.` });
    if (g.rsa.headlines.filter(Boolean).length < 3) errors.push({ path: `groups.${i}.rsa`, message: `"${g.name}" needs at least 3 headlines.` });
    if (g.rsa.descriptions.filter(Boolean).length < 2) errors.push({ path: `groups.${i}.rsa`, message: `"${g.name}" needs at least 2 descriptions.` });
  });
  const a = spec.assets;
  return {
    ok: errors.length === 0,
    validation: { ok: errors.length === 0, errors },
    summary: [
      `One Search campaign "${spec.name}" with a daily budget of Rs ${spec.budgetDailyInr}.`,
      `${spec.groups.length} keyword group(s), ${kw} keyword(s), one ad per group.`,
      `Shows in ${spec.locations.includeIds.length} location area(s) and ${spec.languageIds.length} language(s).`,
    ],
    adStrengthHints: spec.groups.map((g) => { const s = rsaStrength(g.rsa, g.keywords); return { groupName: g.name, strength: s.strength, tips: s.tips }; }),
    operations: [
      { type: "Campaign", count: 1 }, { type: "Campaign budget", count: 1 }, { type: "Ad groups", count: spec.groups.length },
      { type: "Keywords", count: kw }, { type: "Responsive search ads", count: spec.groups.length },
      { type: "Extensions", count: (a?.sitelinks?.length ?? 0) + (a?.callouts?.length ?? 0) + (a?.structuredSnippets?.length ?? 0) + (a?.prices?.length ?? 0) + (a?.promotions?.length ?? 0) + (a?.call ? 1 : 0) },
    ],
    worstCaseDailyInr: spec.budgetDailyInr * 2,
  };
}
