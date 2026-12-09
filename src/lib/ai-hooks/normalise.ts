import { OTHER, type DimensionDef } from "./dimensions";

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Common synonyms the model may produce, mapped to the controlled vocabulary (per dimension key). */
const SYNONYMS: Record<string, Record<string, string>> = {
  offer_type: { "percentage off": "Percent off", discount: "Percent off", "percent discount": "Percent off", bogo: "Buy one get one", combo: "Bundle / combo", bundle: "Bundle / combo", "free delivery": "Free shipping" },
  social_proof: { reviews: "Customer reviews", ratings: "Star rating", rating: "Star rating", testimonials: "Customer reviews", influencer: "Celebrity / influencer" },
  concept: { demo: "Product demo", demonstration: "Product demo", "before and after": "Before / after", "ugc testimonial": "Testimonial" },
  production_style: { ugc: "User-generated (phone)", "user generated": "User-generated (phone)", studio: "Studio shoot", lifestyle: "Lifestyle shoot" },
  presenter_gender: { female: "Woman", male: "Man", women: "Woman", men: "Man", none: "No person shown", "no person": "No person shown", group: "Multiple people" },
  text_language: { none: "No text", "no text": "No text" },
  cta: { "buy now": "Shop now", shop: "Shop now", none: "No clear call to action", "no cta": "No clear call to action" },
  setting: { indoor: "Home", indoors: "Home", outdoors: "Outdoor", shop: "Store", retail: "Store" },
  theme: { festive: "Diwali", wedding: "Wedding season", everyday: "Everyday / no occasion", none: "Everyday / no occasion", sale: "Sale event" },
};

/**
 * Maps whatever the model returned to the controlled vocabulary, or "Other". Never invents a new label for built-in
 * dimensions, so the same idea is never split across spellings.
 */
export function normaliseValue(def: DimensionDef, raw: unknown): string {
  if (typeof raw !== "string") return OTHER;
  const text = raw.trim();
  if (!text) return OTHER;
  if (def.isCustom) return normaliseFreeText(text);
  const c = clean(text);
  if (!c || c === "other" || c === "unknown" || c === "unclear" || c === "n a") return OTHER;
  for (const v of def.vocab) if (clean(v) === c) return v;
  const syn = SYNONYMS[def.key]?.[c];
  if (syn && def.vocab.includes(syn)) return syn;
  // Light containment match, only when exactly one vocabulary entry matches.
  const hits = def.vocab.filter((v) => {
    const cv = clean(v);
    return cv.length >= 4 && c.length >= 4 && (c.includes(cv) || cv.includes(c));
  });
  return hits.length === 1 ? hits[0] : OTHER;
}

/** Custom dimensions have no fixed list: tidy the text so "Warm tone" and "warm tone." group together. */
export function normaliseFreeText(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ").replace(/[.!,;:]+$/, "").slice(0, 40);
  if (!t || clean(t) === "other") return OTHER;
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}
