/** Pure helpers for the Google Ads Studio (no network, no DB). Unit-tested in helpers.test.ts. */
import { createHash } from "node:crypto";
import type {
  CustomerMatchHashedRow, KeywordIdea, KeywordMatchType, RsaSpec, SearchKeyword,
} from "@/lib/studio/google-contract";
import { toMicros } from "@/lib/campaigns/money";

export const HEADLINE_MAX = 30;
export const DESCRIPTION_MAX = 90;
export const PATH_MAX = 15;
export const KEYWORD_MAX_CHARS = 80;
export const KEYWORD_MAX_WORDS = 10;

export { toMicros };

// ---------- keywords ----------
/** Lowercase, collapse spaces, strip match-type brackets/quotes and characters Google rejects. */
export function normalizeKeywordText(raw: string): string {
  return raw
    .trim()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/^"(.*)"$/, "$1")
    .replace(/^\+/, "")
    .replace(/[!@%^()={};~`<>?\\|,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Reads "[exact]", "phrase" in quotes, or plain (broad) typing styles. */
export function detectMatchType(raw: string, fallback: KeywordMatchType = "PHRASE"): KeywordMatchType {
  const t = raw.trim();
  if (/^\[.*\]$/.test(t)) return "EXACT";
  if (/^".*"$/.test(t)) return "PHRASE";
  return fallback;
}

/** Display format as typed in Google Ads: [exact], "phrase", broad. */
export function formatKeyword(text: string, m: KeywordMatchType): string {
  return m === "EXACT" ? `[${text}]` : m === "PHRASE" ? `"${text}"` : text;
}

export function keywordProblem(text: string): string | null {
  if (!text) return "A keyword is empty.";
  if (text.length > KEYWORD_MAX_CHARS) return `"${text.slice(0, 20)}..." is longer than ${KEYWORD_MAX_CHARS} characters.`;
  if (text.split(" ").length > KEYWORD_MAX_WORDS) return `"${text.slice(0, 20)}..." has more than ${KEYWORD_MAX_WORDS} words.`;
  return null;
}

/** Normalise and remove duplicates (same text + match type). Invalid ones are dropped and reported. */
export function dedupeKeywords<T extends { text: string; matchType: KeywordMatchType }>(list: T[]): { keywords: T[]; dropped: string[] } {
  const seen = new Set<string>();
  const keywords: T[] = [];
  const dropped: string[] = [];
  for (const k of list) {
    const text = normalizeKeywordText(k.text);
    const bad = keywordProblem(text);
    if (bad) { dropped.push(bad); continue; }
    const key = `${k.matchType}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push({ ...k, text });
  }
  return { keywords, dropped };
}

// ---------- text limits ----------
export function checkRsaLimits(rsa: RsaSpec): string[] {
  const out: string[] = [];
  const h = rsa.headlines.map((x) => x.trim()).filter(Boolean);
  const d = rsa.descriptions.map((x) => x.trim()).filter(Boolean);
  if (h.length < 3) out.push("Add at least 3 headlines.");
  if (h.length > 15) out.push("Use at most 15 headlines.");
  if (d.length < 2) out.push("Add at least 2 descriptions.");
  if (d.length > 4) out.push("Use at most 4 descriptions.");
  h.forEach((x, i) => { if (x.length > HEADLINE_MAX) out.push(`Headline ${i + 1} is ${x.length} characters; the limit is ${HEADLINE_MAX}.`); });
  d.forEach((x, i) => { if (x.length > DESCRIPTION_MAX) out.push(`Description ${i + 1} is ${x.length} characters; the limit is ${DESCRIPTION_MAX}.`); });
  if (new Set(h.map((x) => x.toLowerCase())).size !== h.length) out.push("Two headlines are identical. Google needs each one to be different.");
  if (new Set(d.map((x) => x.toLowerCase())).size !== d.length) out.push("Two descriptions are identical.");
  for (const p of [rsa.path1, rsa.path2]) if (p && p.length > PATH_MAX) out.push(`Display path "${p}" is longer than ${PATH_MAX} characters.`);
  if (rsa.path2 && !rsa.path1) out.push("Fill in the first display path before the second.");
  (rsa.pins?.headlines ?? []).forEach((p) => { if (!h.includes(p.text)) out.push(`A pinned headline ("${p.text.slice(0, 20)}") is not in your headline list.`); });
  (rsa.pins?.descriptions ?? []).forEach((p) => {
    if (!d.includes(p.text)) out.push(`A pinned description ("${p.text.slice(0, 20)}") is not in your description list.`);
    if (p.position > 2) out.push("Descriptions can only be pinned to position 1 or 2.");
  });
  return out;
}

// ---------- keyword group suggestion ----------
const STOP = new Set(["a", "an", "the", "for", "in", "on", "of", "to", "and", "or", "with", "near", "me", "at", "by", "online", "best", "buy"]);
export function stem(w: string): string {
  let s = w.toLowerCase();
  if (s.length > 4 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 4 && s.endsWith("es")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s")) s = s.slice(0, -1);
  if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  return s;
}
const stems = (text: string) => [...new Set(normalizeKeywordText(text).split(" ").filter((w) => w && !STOP.has(w)).map(stem))];

export interface SuggestedGroup { name: string; theme: string; keywords: SearchKeyword[] }

/** Cluster ideas by the most shared theme word. Words in nearly every idea (the head term) are ignored. */
export function suggestKeywordGroups(ideas: KeywordIdea[], opts: { maxGroups?: number; perGroup?: number; matchType?: KeywordMatchType } = {}): SuggestedGroup[] {
  const maxGroups = opts.maxGroups ?? 8;
  const perGroup = opts.perGroup ?? 15;
  const mt = opts.matchType ?? "PHRASE";
  const uniq = [...new Map(ideas.map((i) => [normalizeKeywordText(i.text), i])).values()].filter((i) => !keywordProblem(normalizeKeywordText(i.text)));
  const sorted = uniq.sort((a, b) => (b.avgMonthlySearches ?? 0) - (a.avgMonthlySearches ?? 0));
  const freq = new Map<string, number>();
  const idea2stems = new Map<KeywordIdea, string[]>();
  for (const i of sorted) { const s = stems(i.text); idea2stems.set(i, s); s.forEach((x) => freq.set(x, (freq.get(x) ?? 0) + 1)); }
  const headCut = sorted.length >= 6 ? sorted.length * 0.8 : Infinity;
  const usable = [...freq.entries()].filter(([, n]) => n >= 2 && n < headCut).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const groups = new Map<string, KeywordIdea[]>();
  const left: KeywordIdea[] = [];
  for (const i of sorted) {
    const s = idea2stems.get(i) ?? [];
    const theme = usable.find(([w]) => s.includes(w))?.[0];
    if (theme && (groups.has(theme) || groups.size < maxGroups - 1)) groups.set(theme, [...(groups.get(theme) ?? []), i]);
    else left.push(i);
  }
  const toKw = (list: KeywordIdea[]): SearchKeyword[] => list.slice(0, perGroup).map((i) => ({ text: normalizeKeywordText(i.text), matchType: mt }));
  const out: SuggestedGroup[] = [...groups.entries()].map(([theme, list]) => ({ name: theme[0].toUpperCase() + theme.slice(1), theme, keywords: toKw(list) }));
  if (left.length) out.push({ name: "General", theme: "general", keywords: toKw(left) });
  return out;
}

// ---------- ad strength heuristic (local estimate; Google decides the real rating) ----------
export function estimateAdStrength(rsa: RsaSpec, keywords: SearchKeyword[]): { strength: "POOR" | "AVERAGE" | "GOOD" | "EXCELLENT"; tips: string[] } {
  const tips: string[] = [];
  const h = [...new Set(rsa.headlines.map((x) => x.trim()).filter(Boolean))];
  const d = [...new Set(rsa.descriptions.map((x) => x.trim()).filter(Boolean))];
  let score = 0;
  score += (Math.min(h.length, 15) / 15) * 35;
  if (h.length < 8) tips.push(`Add more headlines (you have ${h.length}; 8 to 15 works best).`);
  score += (Math.min(d.length, 4) / 4) * 15;
  if (d.length < 4) tips.push("Add up to 4 descriptions so Google can test more combinations.");
  const kwWords = [...new Set(keywords.flatMap((k) => stems(k.text)))];
  const withKw = h.filter((x) => { const s = stems(x); return kwWords.some((w) => s.includes(w)); }).length;
  score += Math.min(withKw / Math.max(1, Math.min(3, h.length)), 1) * 25;
  if (withKw < 2) tips.push("Use your main keywords in at least 2 headlines so people see what they searched for.");
  const firstWords = new Set(h.map((x) => x.toLowerCase().split(" ")[0]));
  const diversity = h.length ? firstWords.size / h.length : 0;
  score += diversity * 15;
  if (h.length >= 4 && diversity < 0.6) tips.push("Many headlines start with the same word. Mix them up: benefits, offers, trust, delivery.");
  const pins = (rsa.pins?.headlines?.length ?? 0) + (rsa.pins?.descriptions?.length ?? 0);
  score += pins === 0 ? 10 : pins <= 2 ? 6 : 0;
  if (pins > 2) tips.push("Too many pinned lines limit how much Google can test. Pin only what you must show.");
  const strength = score >= 85 ? "EXCELLENT" : score >= 65 ? "GOOD" : score >= 40 ? "AVERAGE" : "POOR";
  return { strength, tips };
}

// ---------- customer match ----------
export const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function normalizeEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  const m = e.match(/^([^@\s]+)@([^@\s]+\.[^@\s]+)$/);
  if (!m) return null;
  let user = m[1];
  const domain = m[2];
  if (domain === "gmail.com" || domain === "googlemail.com") {
    user = user.replace(/\./g, "");
    if (!user) return null;
  }
  return `${user}@${domain}`;
}

/** Indian mobiles to E.164 (+91XXXXXXXXXX); other countries only if already written with a leading +. */
export function normalizePhoneE164(raw: string): string | null {
  const t = raw.trim();
  const d = t.replace(/\D/g, "");
  if (t.startsWith("+")) return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  if (d.length === 10 && /^[6-9]/.test(d)) return `+91${d}`;
  if (d.length === 11 && d.startsWith("0") && /^[6-9]/.test(d[1])) return `+91${d.slice(1)}`;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d[2])) return `+${d}`;
  if (d.length === 14 && d.startsWith("0091")) return `+${d.slice(2)}`;
  return null;
}

export const normalizeName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export interface CustomerMatchRaw { email?: string; phone?: string; firstName?: string; lastName?: string; postalCode?: string }
/** Normalise + hash. Raw values never leave this function. A row with no usable identifier is invalid (null). */
export function hashCustomerRow(r: CustomerMatchRaw): CustomerMatchHashedRow | null {
  const out: CustomerMatchHashedRow = {};
  const email = r.email ? normalizeEmail(r.email) : null;
  const phone = r.phone ? normalizePhoneE164(r.phone) : null;
  if (email) out.hashedEmail = sha256Hex(email);
  if (phone) out.hashedPhone = sha256Hex(phone);
  const fn = r.firstName ? normalizeName(r.firstName) : "";
  const ln = r.lastName ? normalizeName(r.lastName) : "";
  const pin = r.postalCode?.replace(/\s/g, "");
  if (fn && ln && pin && /^\d{6}$/.test(pin)) {
    out.hashedFirstName = sha256Hex(fn); out.hashedLastName = sha256Hex(ln); out.countryCode = "IN"; out.postalCode = pin;
  }
  return out.hashedEmail || out.hashedPhone || out.hashedFirstName ? out : null;
}

const HEX64 = /^[0-9a-f]{64}$/;
/** Split already-hashed rows into sendable and invalid (badly hashed rows would never match). */
export function partitionHashedRows(rows: CustomerMatchHashedRow[]): { valid: CustomerMatchHashedRow[]; invalid: number } {
  const ok = (v?: string) => v === undefined || HEX64.test(v);
  const valid = rows.filter((r) =>
    ok(r.hashedEmail) && ok(r.hashedPhone) && ok(r.hashedFirstName) && ok(r.hashedLastName) &&
    Boolean(r.hashedEmail || r.hashedPhone || (r.hashedFirstName && r.hashedLastName && r.postalCode)));
  return { valid, invalid: rows.length - valid.length };
}

/** Rows to OfflineUserDataJob create operations (one UserData per row). */
export function customerMatchOperations(rows: CustomerMatchHashedRow[]): { create: { userIdentifiers: Record<string, unknown>[] } }[] {
  return rows.map((r) => {
    const ids: Record<string, unknown>[] = [];
    if (r.hashedEmail) ids.push({ hashedEmail: r.hashedEmail });
    if (r.hashedPhone) ids.push({ hashedPhoneNumber: r.hashedPhone });
    if (r.hashedFirstName && r.hashedLastName && r.postalCode)
      ids.push({ addressInfo: { hashedFirstName: r.hashedFirstName, hashedLastName: r.hashedLastName, countryCode: r.countryCode ?? "IN", postalCode: r.postalCode } });
    return { create: { userIdentifiers: ids } };
  });
}
