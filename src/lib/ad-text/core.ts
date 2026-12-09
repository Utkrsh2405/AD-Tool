/** Pure ad-text rotation logic: platform limits, validation, rotation shares, winner pick, CSV. No db / network imports. */

export type AdPlatform = "META" | "GOOGLE";
export type Strategy = "EVEN" | "WEIGHTED" | "TEST_THEN_PICK";
export type Frequency = "DAILY" | "WEEKLY" | "FORTNIGHTLY";

export const MIN_VARIANTS = 2;
export const MAX_VARIANTS = 6;
export const TEST_DAYS_MIN = 3;
export const TEST_DAYS_MAX = 30;
export const MIN_IMPRESSIONS_TO_PICK = 1000;

export const LIMITS = {
  GOOGLE: { headline: 30, body: 90, headlineLabel: "Headline", bodyLabel: "Description", bodyHard: 90, headlineHard: 30 },
  META: { headline: 40, body: 125, headlineLabel: "Headline", bodyLabel: "Primary text", bodyHard: 2200, headlineHard: 255 },
} as const;

export interface Variant { headline: string; body: string }
export interface Issue { field: "headline" | "body"; level: "error" | "warning"; message: string }

export const normalise = (s: string): string => s.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();

/** Checks one variant against the platform's limits. Google limits are hard; Meta limits are recommended (it cuts longer text off). */
export function validateVariant(platform: AdPlatform, v: Variant): Issue[] {
  const L = LIMITS[platform];
  const issues: Issue[] = [];
  const h = normalise(v.headline), b = normalise(v.body);
  if (!h) issues.push({ field: "headline", level: "error", message: `${L.headlineLabel} is empty.` });
  if (!b) issues.push({ field: "body", level: "error", message: `${L.bodyLabel} is empty.` });
  if (h.length > L.headlineHard) issues.push({ field: "headline", level: "error", message: `${L.headlineLabel} is ${h.length} characters. The most allowed is ${L.headlineHard}.` });
  else if (h.length > L.headline) issues.push({ field: "headline", level: "warning", message: `${L.headlineLabel} is ${h.length} characters. Over ${L.headline} may be cut off.` });
  if (b.length > L.bodyHard) issues.push({ field: "body", level: "error", message: `${L.bodyLabel} is ${b.length} characters. The most allowed is ${L.bodyHard}.` });
  else if (b.length > L.body) issues.push({ field: "body", level: "warning", message: `${L.bodyLabel} is ${b.length} characters. Over ${L.body} may be cut off.` });
  if (platform === "GOOGLE" && h.includes("!")) issues.push({ field: "headline", level: "error", message: "Google does not allow an exclamation mark in a headline." });
  return issues;
}

export interface SetCheck { ok: boolean; errors: string[]; warnings: string[]; perVariant: Issue[][] }
/** Checks the whole set: 2 to 6 variants, each valid, no duplicates. */
export function validateSet(platform: AdPlatform, variants: Variant[]): SetCheck {
  const errors: string[] = [], warnings: string[] = [];
  if (variants.length < MIN_VARIANTS) errors.push(`Add at least ${MIN_VARIANTS} versions to rotate.`);
  if (variants.length > MAX_VARIANTS) errors.push(`Use at most ${MAX_VARIANTS} versions.`);
  const perVariant = variants.map((v) => validateVariant(platform, v));
  perVariant.forEach((iss, i) => {
    for (const x of iss) (x.level === "error" ? errors : warnings).push(`Version ${i + 1}: ${x.message}`);
  });
  const seen = new Map<string, number>();
  variants.forEach((v, i) => {
    const k = `${normalise(v.headline).toLowerCase()}|${normalise(v.body).toLowerCase()}`;
    if (normalise(v.headline) && seen.has(k)) errors.push(`Version ${i + 1} is the same as version ${seen.get(k)! + 1}.`);
    else seen.set(k, i);
  });
  return { ok: errors.length === 0, errors, warnings, perVariant };
}

/** Whole-number shares that add up to exactly 100. */
export function rotationShares(strategy: Strategy, n: number, weights?: number[]): number[] {
  if (n <= 0) return [];
  let w = Array.from({ length: n }, () => 1);
  if (strategy === "WEIGHTED" && weights && weights.length === n && weights.every((x) => Number.isFinite(x) && x >= 0) && weights.some((x) => x > 0)) w = weights;
  const total = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (x / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k].i]++;
  return out;
}

export interface VariantStats { impressions: number; clicks: number }
/** Picks the test winner by click rate. Needs enough impressions on every version, else returns null (keep testing). */
export function pickWinner(stats: VariantStats[]): number | null {
  if (stats.length < MIN_VARIANTS || stats.some((s) => s.impressions < MIN_IMPRESSIONS_TO_PICK)) return null;
  let best = -1, bestRate = -1, tie = false;
  stats.forEach((s, i) => {
    const r = s.clicks / s.impressions;
    if (r > bestRate + 1e-12) { best = i; bestRate = r; tie = false; } else if (Math.abs(r - bestRate) <= 1e-12) tie = true;
  });
  return tie ? null : best;
}

export interface RotationDef {
  platform: AdPlatform; campaignExtId: string; campaignName: string;
  variants: Variant[]; strategy: Strategy; frequency: Frequency; testDays: number; weights: number[];
}

export function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function rotationCsv(r: RotationDef): string {
  const shares = rotationShares(r.strategy, r.variants.length, r.weights);
  const L = LIMITS[r.platform];
  const head = ["platform", "campaign", "version", L.headlineLabel.toLowerCase(), L.bodyLabel.toLowerCase().replace(" ", "_"), "share_percent", "strategy", "frequency"];
  const lines = [head.join(",")];
  r.variants.forEach((v, i) => lines.push([r.platform, r.campaignName, i + 1, normalise(v.headline), normalise(v.body), shares[i], r.strategy, r.frequency].map(csvCell).join(",")));
  return lines.join("\r\n") + "\r\n";
}

/** Keeps only valid, de-duplicated suggestions (AI or sample), trimmed to the platform limits, up to `max`. */
export function filterSuggestions(platform: AdPlatform, items: Variant[], max = MAX_VARIANTS): Variant[] {
  const out: Variant[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const v = { headline: normalise(it.headline), body: normalise(it.body) };
    if (validateVariant(platform, v).some((x) => x.level === "error" || x.message.includes("may be cut off"))) continue;
    const k = `${v.headline.toLowerCase()}|${v.body.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}
