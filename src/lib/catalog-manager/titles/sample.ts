import { PLATFORM_MAX, sanitizeField, wordsOf, hasPromo, type TitleSource } from "./constraints";

export interface TitleStyle {
  brand: boolean;
  productType: boolean;
  /** Key attributes taken from the product's tags. */
  attributes: boolean;
  sizeColour: boolean;
}
export const DEFAULT_STYLE: TitleStyle = { brand: true, productType: true, attributes: true, sizeColour: true };

const titleCase = (w: string) => (w.length <= 2 || /\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase());
const cleanWord = (w: string) => (w === w.toUpperCase() && w.length >= 4 ? titleCase(w) : w);

function trimAtWord(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const i = cut.lastIndexOf(" ");
  return (i > 10 ? cut.slice(0, i) : cut).trim();
}

/** Deterministic, rule-based suggestion. Uses only the product's own words, so it passes the validator. */
export function sampleTitle(src: TitleSource, style: TitleStyle, maxLen: number = PLATFORM_MAX.GOOGLE): string {
  const base = sanitizeField(src.title)
    .split(/\s+/)
    .filter((w) => w && !hasPromo(w))
    .map(cleanWord);
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (words: string[]) => {
    for (const w of words) {
      const k = w.toLowerCase();
      if (!k || seen.has(k) || hasPromo(w)) continue;
      seen.add(k);
      out.push(w);
    }
  };
  if (style.brand && src.vendor) push(sanitizeField(src.vendor, 60).split(/\s+/).map(cleanWord));
  push(base);
  if (style.productType && src.productType) push(sanitizeField(src.productType, 60).split(/\s+/).map(cleanWord));
  if (style.attributes) {
    const tags = (src.tags ?? []).map((t) => sanitizeField(t, 30)).filter((t) => t && !/[:_]/.test(t) && wordsOf(t).length === 1);
    push(tags.slice(0, 2).map(cleanWord));
  }
  if (style.sizeColour) {
    const parts = (src.variantTitles ?? [])
      .flatMap((v) => sanitizeField(v, 40).split("/").map((p) => p.trim()))
      .filter((p) => p && !/^default( title)?$/i.test(p));
    push([...new Set(parts)].slice(0, 2).flatMap((p) => p.split(/\s+/)).map(cleanWord));
  }
  return trimAtWord(out.join(" "), maxLen);
}
