/**
 * AI Hooks dimension catalogue. Pure data, no server imports.
 * `source` says what the AI needs to see to tag a creative:
 *  - IMAGE_COPY: a picture and/or the ad text is enough (real tagging works today).
 *  - VIDEO_AUDIO: needs the actual video or sound. Claude cannot hear audio, so these are sample-only for now.
 */
export type DimensionSource = "IMAGE_COPY" | "VIDEO_AUDIO";

export const OTHER = "Other";

export interface DimensionDef {
  key: string;
  label: string;
  help: string;
  source: DimensionSource;
  /** Controlled vocabulary (without "Other", which is always allowed). Empty for custom dimensions. */
  vocab: string[];
  isCustom?: boolean;
}

export const BUILTIN_DIMENSIONS: DimensionDef[] = [
  { key: "theme", label: "Theme / occasion", help: "The festival, season or moment the ad is built around.", source: "IMAGE_COPY",
    vocab: ["Diwali", "Wedding season", "Summer", "Monsoon", "Winter", "Republic Day", "Raksha Bandhan", "Everyday / no occasion", "Sale event"] },
  { key: "spoken_language", label: "Spoken language", help: "The language people speak in the video.", source: "VIDEO_AUDIO",
    vocab: ["Hindi", "English", "Hinglish", "Tamil", "Telugu", "Kannada", "Marathi", "Bengali", "No speech"] },
  { key: "production_style", label: "Production style", help: "How the creative was made.", source: "IMAGE_COPY",
    vocab: ["Studio shoot", "User-generated (phone)", "Lifestyle shoot", "Graphic / illustration", "Product on plain background", "Screenshot / social post"] },
  { key: "presenter_gender", label: "Presenter gender", help: "Who is shown or speaking.", source: "IMAGE_COPY",
    vocab: ["Woman", "Man", "Multiple people", "No person shown"] },
  { key: "opening_hook", label: "Opening hook style", help: "How the ad grabs attention first.", source: "IMAGE_COPY",
    vocab: ["Question", "Bold claim", "Problem statement", "Offer first", "Curiosity", "Social proof first", "Product close-up"] },
  { key: "first_3_seconds", label: "First 3 seconds", help: "What happens at the very start of a video.", source: "VIDEO_AUDIO",
    vocab: ["Face to camera", "Product close-up", "Text on screen", "Action / movement", "Before shot", "Logo or brand intro"] },
  { key: "concept", label: "Creative concept", help: "The story the ad tells.", source: "IMAGE_COPY",
    vocab: ["Testimonial", "Product demo", "Before / after", "Unboxing", "Lifestyle", "Comparison", "Offer announcement"] },
  { key: "offer_type", label: "Offer type", help: "The kind of deal shown, if any.", source: "IMAGE_COPY",
    vocab: ["Percent off", "Flat amount off", "Free gift", "Bundle / combo", "Free shipping", "Buy one get one", "No offer"] },
  { key: "social_proof", label: "Social proof", help: "Evidence that other people like it.", source: "IMAGE_COPY",
    vocab: ["Star rating", "Customer reviews", "Number of customers", "Celebrity / influencer", "Press mention", "None"] },
  { key: "text_language", label: "On-screen text language", help: "The language of the words written on the creative.", source: "IMAGE_COPY",
    vocab: ["English", "Hindi", "Hinglish", "Tamil", "Telugu", "Kannada", "Marathi", "Bengali", "No text"] },
  { key: "editing_pace", label: "Editing pace", help: "How fast the video cuts.", source: "VIDEO_AUDIO",
    vocab: ["Slow", "Medium", "Fast", "Very fast"] },
  { key: "music_tone", label: "Music / audio tone", help: "The feel of the sound.", source: "VIDEO_AUDIO",
    vocab: ["Upbeat", "Calm", "Emotional", "Trending audio", "Voice-over only", "No sound"] },
  { key: "setting", label: "Setting", help: "Where the ad is set.", source: "IMAGE_COPY",
    vocab: ["Home", "Outdoor", "Store", "Studio", "Office", "Festive decor", "Not clear"] },
  { key: "cta", label: "Call to action", help: "What the ad asks people to do.", source: "IMAGE_COPY",
    vocab: ["Shop now", "Learn more", "Get offer", "Order now", "Sign up", "Limited-time urgency", "No clear call to action"] },
];

export const MAX_CUSTOM_DIMENSIONS = 5;
export const NEEDS_VIDEO_LABEL = "Needs video analysis (coming soon)";

export function dimensionByKey(key: string, custom: DimensionDef[] = []): DimensionDef | undefined {
  return BUILTIN_DIMENSIONS.find((d) => d.key === key) ?? custom.find((d) => d.key === key);
}

export function isImageDerivable(d: DimensionDef): boolean {
  return d.source === "IMAGE_COPY";
}

/** Turns a label typed by a person into a stable key. Always prefixed so it can never clash with a built-in key. */
export function customKeyFromLabel(label: string): string {
  const slug = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  return `custom_${slug || "dimension"}`;
}

export function validateCustomDimension(label: string, description: string): string | null {
  const l = label.trim();
  if (l.length < 2 || l.length > 40) return "Give your dimension a short name (2 to 40 characters).";
  if (description.trim().length < 5 || description.length > 300) return "Describe in a sentence what the AI should look for (5 to 300 characters).";
  return null;
}
