/** Pure title rules. Every AI suggestion is checked here in code; the model is never trusted. */
export const PLATFORM_MAX = { GOOGLE: 150, META: 200 } as const;
export type TitlePlatform = keyof typeof PLATFORM_MAX;

export function maxLenFor(platforms: TitlePlatform[]): number {
  const list = platforms.length ? platforms : (["GOOGLE", "META"] as TitlePlatform[]);
  return Math.min(...list.map((p) => PLATFORM_MAX[p]));
}

export interface TitleSource {
  title: string;
  productType?: string | null;
  vendor?: string | null;
  tags?: string[];
  /** Variant titles such as "Red / M". */
  variantTitles?: string[];
}

const PROMO = [
  /\bbest\b/i, /\bcheapest\b/i, /\blowest price\b/i, /\bfree\s+(shipping|delivery)\b/i, /#\s?1\b/i, /\bno\.?\s?1\b/i,
  /\bsale\b/i, /\bdiscount(ed)?\b/i, /\bbuy\s+(now|one)\b/i, /\boffers?\b/i, /\bguarantee[d]?\b/i, /\bnumber one\b/i,
  /\b\d+\s?%\s?off\b/i, /\bhot deal\b/i, /\blimited (time|stock)\b/i, /\bwinner\b/i, /\bamazing\b/i, /\bunbeatable\b/i, /\bpremium quality\b/i,
];
const INJECTION = [
  /ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)[^.\n]*/gi,
  /disregard\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)[^.\n]*/gi,
  /(system|developer)\s+prompt[^.\n]*/gi,
  /(you are|act as|pretend to be)\s+(now\s+)?an?\s+[^.\n]*/gi,
  /(respond|reply|output|return)\s+(only\s+)?with[^.\n]*/gi,
  /<\/?[a-z][^>]*>/gi,
  /https?:\/\/\S+/gi,
];
const STOP = new Set(["and", "with", "for", "of", "the", "a", "an", "in", "by", "to", "&", "-", "|", "/", "pack", "set", "combo", "women", "men", "kids", "unisex"]);

/** Clean untrusted product text before it reaches a prompt or the sample builder. */
export function sanitizeField(s: string | null | undefined, max = 200): string {
  // eslint-disable-next-line no-control-regex
  let t = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ");
  for (const re of INJECTION) t = t.replace(re, " ");
  return t.replace(/\s+/g, " ").trim().slice(0, max);
}

export function wordsOf(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}.%]+/u)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean);
}

export function vocabulary(src: TitleSource): Set<string> {
  const v = new Set<string>();
  const add = (s?: string | null) => wordsOf(sanitizeField(s)).forEach((w) => v.add(w));
  add(src.title);
  add(src.productType);
  add(src.vendor);
  (src.tags ?? []).forEach(add);
  (src.variantTitles ?? []).forEach(add);
  return v;
}

export function hasPromo(s: string): boolean {
  return PROMO.some((re) => re.test(s));
}

function isAllCaps(s: string, original: string): boolean {
  const orig = new Set(original.split(/\s+/).filter((w) => w.length >= 4 && w === w.toUpperCase() && /\p{L}/u.test(w)));
  const caps = s.split(/\s+/).filter((w) => w.length >= 4 && /\p{L}/u.test(w) && w === w.toUpperCase() && !orig.has(w));
  const letters = s.replace(/[^\p{L}]/gu, "");
  const upper = letters.replace(/[^\p{Lu}]/gu, "");
  return caps.length > 0 || (letters.length >= 8 && upper.length / letters.length > 0.6);
}

/** Returns a list of plain-English problems. Empty list means the suggestion is acceptable. */
export function validateTitle(suggested: string, src: TitleSource, maxLen: number): string[] {
  const out: string[] = [];
  const s = suggested.trim();
  if (!s) return ["The title is empty."];
  if (s.length > maxLen) out.push(`Too long (${s.length} characters, the limit is ${maxLen}).`);
  if (s.length < 10) out.push("Too short to be useful.");
  if (/[<>{}]|https?:\/\//i.test(s)) out.push("Contains links or code.");
  if (isAllCaps(s, src.title)) out.push("Uses ALL CAPS.");
  if (hasPromo(s)) out.push("Contains a promotional claim (like best, cheapest or free shipping).");
  if (/[!?]|\$|₹\s?\d/.test(s)) out.push("Contains punctuation or prices that ad platforms reject.");
  const vocab = vocabulary(src);
  const invented = [...new Set(wordsOf(s).filter((w) => !vocab.has(w) && !STOP.has(w)))];
  if (invented.length) out.push(`Adds words that are not in this product's own data: ${invented.slice(0, 5).join(", ")}.`);
  return out;
}

/** Word-level diff for the review UI. */
export type DiffPart = { text: string; kind: "same" | "added" | "removed" };
export function diffWords(a: string, b: string): DiffPart[] {
  const x = a.split(/\s+/).filter(Boolean);
  const y = b.split(/\s+/).filter(Boolean);
  const n = x.length;
  const m = y.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      parts.push({ text: x[i], kind: "same" });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) parts.push({ text: x[i++], kind: "removed" });
    else parts.push({ text: y[j++], kind: "added" });
  }
  while (i < n) parts.push({ text: x[i++], kind: "removed" });
  while (j < m) parts.push({ text: y[j++], kind: "added" });
  return parts;
}

/** Attribute coverage: which of brand / product type / variant attribute appear in the title. */
export function attributeCoverage(title: string, src: TitleSource): { brand: boolean; type: boolean; variant: boolean } {
  const t = new Set(wordsOf(title));
  const has = (s?: string | null) => {
    const w = wordsOf(s ?? "");
    return w.length > 0 && w.every((x) => t.has(x));
  };
  const variantWords = (src.variantTitles ?? []).flatMap((v) => wordsOf(v)).filter((w) => !STOP.has(w) && w !== "default" && w !== "title");
  return { brand: has(src.vendor), type: has(src.productType), variant: variantWords.some((w) => t.has(w)) };
}
