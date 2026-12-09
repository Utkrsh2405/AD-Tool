/** Pure helpers (safe to import from client components): keyword parsing, ad strength, conflicts, grouping, normalising. */
import type { KeywordIdea, KeywordMatchType, NegativeKeyword, RsaSpec, SearchKeyword } from "@/lib/studio/google-contract";

export const MATCH_LABEL: Record<KeywordMatchType, string> = { BROAD: "Broad", PHRASE: "Phrase", EXACT: "Exact" };
export const MATCH_HELP: Record<KeywordMatchType, string> = {
  BROAD: "Broad: shows for related searches too (widest reach).",
  PHRASE: "Phrase: shows when the search contains your words in that order.",
  EXACT: "Exact: shows only for this search or very close versions.",
};

export function formatKeyword(k: { text: string; matchType: KeywordMatchType }): string {
  return k.matchType === "EXACT" ? `[${k.text}]` : k.matchType === "PHRASE" ? `"${k.text}"` : k.text;
}
export const keywordKey = (k: { text: string; matchType: KeywordMatchType }) => `${k.matchType}:${k.text.toLowerCase()}`;
const cleanText = (s: string) => s.replace(/[[\]"]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Parses one line: [exact], "phrase", or plain (uses the default match type). A leading "-" is dropped. */
export function parseKeywordLine(line: string, fallback: KeywordMatchType = "BROAD"): SearchKeyword | null {
  const s = line.trim().replace(/^-+\s*/, "");
  if (!s) return null;
  let matchType = fallback;
  if (/^\[.*\]$/.test(s)) matchType = "EXACT";
  else if (/^".*"$/.test(s)) matchType = "PHRASE";
  const text = cleanText(s);
  if (!text || text.length > 80) return null;
  return { text, matchType };
}

export function parseKeywordBulk(text: string, fallback: KeywordMatchType = "BROAD"): { keywords: SearchKeyword[]; skipped: number } {
  const seen = new Set<string>();
  const keywords: SearchKeyword[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const k = parseKeywordLine(raw, fallback);
    if (!k) { skipped++; continue; }
    const key = keywordKey(k);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    keywords.push(k);
  }
  return { keywords, skipped };
}

export function dedupeKeywords<T extends { text: string; matchType: KeywordMatchType }>(list: T[]): { kept: T[]; removed: number } {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const k of list) { const key = keywordKey(k); if (!seen.has(key)) { seen.add(key); kept.push(k); } }
  return { kept, removed: list.length - kept.length };
}

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
/** Which negatives would stop which positive keywords from showing (simple, conservative model of Google's matching). */
export function findNegativeConflicts(positives: { text: string; matchType: KeywordMatchType }[], negatives: NegativeKeyword[]): { positive: string; negative: string }[] {
  const out: { positive: string; negative: string }[] = [];
  for (const p of positives) {
    const pw = words(p.text);
    for (const n of negatives) {
      const nw = words(n.text);
      if (nw.length === 0) continue;
      let blocked = false;
      if (n.matchType === "EXACT") blocked = nw.join(" ") === pw.join(" ");
      else if (n.matchType === "PHRASE") blocked = (" " + pw.join(" ") + " ").includes(" " + nw.join(" ") + " ");
      else blocked = nw.every((w) => pw.includes(w));
      if (blocked) out.push({ positive: formatKeyword(p), negative: formatKeyword(n) });
    }
  }
  return out;
}

/** Ad strength: a simple local estimate; Google decides the final rating. */
export function rsaStrength(rsa: RsaSpec, keywords: SearchKeyword[]): { score: number; strength: "POOR" | "AVERAGE" | "GOOD" | "EXCELLENT"; tips: string[] } {
  const tips: string[] = [];
  const hs = rsa.headlines.filter((h) => h.trim());
  const ds = rsa.descriptions.filter((d) => d.trim());
  let score = 0;
  score += (Math.min(hs.length, 15) / 15) * 40;
  score += (Math.min(ds.length, 4) / 4) * 20;
  if (hs.length < 8) tips.push(`Add more headlines (you have ${hs.length}; aim for 8 to 15) so Google can test combinations.`);
  if (ds.length < 3) tips.push(`Add more descriptions (you have ${ds.length}; aim for 3 to 4).`);
  const unique = new Set(hs.map((h) => h.toLowerCase())).size;
  if (unique < hs.length) { score -= 10; tips.push("Some headlines repeat. Make each one say something different."); }
  const kws = keywords.map((k) => k.text.toLowerCase());
  const withKw = hs.filter((h) => kws.some((k) => h.toLowerCase().includes(k.split(" ")[0] ?? "~"))).length;
  if (kws.length && withKw >= 2) score += 20; else if (kws.length) tips.push("Use your main keywords in at least two headlines.");
  const pinned = (rsa.pins?.headlines?.length ?? 0) + (rsa.pins?.descriptions?.length ?? 0);
  if (pinned > 3) { score -= 10; tips.push("You pinned many lines. Pinning limits how much Google can test; pin only what you must."); }
  if (!hs.some((h) => /free|₹|%|off|sale|delivery|cod/i.test(h))) tips.push("Mention an offer, price or free delivery in one headline.");
  else score += 10;
  if (!rsa.path1) tips.push("Add a display path (like /shoes) so the ad looks tidy.");
  else score += 10;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const strength = score >= 85 ? "EXCELLENT" : score >= 65 ? "GOOD" : score >= 40 ? "AVERAGE" : "POOR";
  return { score, strength, tips };
}

/** Groups ideas into themes by the most frequent shared word. */
export function autoGroupIdeas(ideas: KeywordIdea[], maxGroups = 6): { theme: string; ideas: KeywordIdea[] }[] {
  const stop = new Set(["for", "in", "the", "and", "to", "of", "with", "best", "buy", "online", "india", "near", "me"]);
  const count = new Map<string, number>();
  for (const i of ideas) for (const w of new Set(words(i.text))) if (!stop.has(w) && w.length > 2) count.set(w, (count.get(w) ?? 0) + 1);
  const themes = [...count.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, maxGroups).map(([w]) => w);
  const groups = new Map<string, KeywordIdea[]>();
  const other: KeywordIdea[] = [];
  for (const i of ideas) {
    const t = themes.find((th) => words(i.text).includes(th));
    if (t) groups.set(t, [...(groups.get(t) ?? []), i]); else other.push(i);
  }
  const out = [...groups.entries()].map(([theme, list]) => ({ theme, ideas: list }));
  if (other.length) out.push({ theme: "other", ideas: other });
  return out;
}

// ---- Customer Match normalising (hashing happens on the server) ----
export function normaliseEmail(e: string): string | null {
  // Google's documented rule: trim, lowercase, and (gmail.com / googlemail.com only) remove dots before the @. Keep domain and +tag.
  let s = e.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return null;
  const [local, domain] = s.split("@") as [string, string];
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const l = local.replace(/\./g, "");
    if (!l) return null;
    s = `${l}@${domain}`;
  }
  return s;
}
/** Indian mobile to E.164 (+91XXXXXXXXXX) or null. */
export function normalisePhoneE164(p: string): string | null {
  const d = p.replace(/\D/g, "");
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d.length === 11 && d.startsWith("0") ? d.slice(1) : d.length === 10 ? d : "";
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}

export const DEFAULT_LANGUAGES = ["1000", "1023"];
export const LANGUAGES: { id: string; label: string }[] = [
  { id: "1000", label: "English" }, { id: "1023", label: "Hindi" }, { id: "1019", label: "Bengali" },
  { id: "1056", label: "Marathi" }, { id: "1077", label: "Tamil" },
];

/** Splits CSV-ish text into keyword texts for lists (one per line, optional match syntax). */
export function toCsv(rows: { text: string; matchType: KeywordMatchType }[]): string {
  return ["keyword,match_type", ...rows.map((r) => `"${r.text.replace(/"/g, '""')}",${r.matchType}`)].join("\n");
}
