/**
 * SAMPLE AI Hooks data. Made up, deterministic (same output every time), and always shown with a Sample badge.
 * It builds ~48 pretend ads, gives each a value per dimension, then runs the same ranking code the real view uses, so
 * confidence dots here are computed exactly like real ones.
 */
import { rankDimension, type AdPerf, type DimensionTable } from "@/lib/ai-hooks/aggregate";
import { BUILTIN_DIMENSIONS, OTHER, type DimensionDef } from "@/lib/ai-hooks/dimensions";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed: string) {
  let a = hash(seed) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SAMPLE_AD_COUNT = 48;

export interface SampleAd extends AdPerf {
  values: Record<string, string>;
}

/** Values for a custom dimension in sample mode: generic, clearly invented. */
export function sampleVocab(d: DimensionDef): string[] {
  return d.vocab.length ? d.vocab : ["Style A", "Style B", "Style C", "Style D"];
}

export function buildSampleAds(dims: DimensionDef[], platform: "ALL" | "META" | "GOOGLE" = "ALL"): SampleAd[] {
  const ads: SampleAd[] = [];
  for (let i = 0; i < SAMPLE_AD_COUNT; i++) {
    const r = rng(`sample-ad-${i}`);
    const plat: "META" | "GOOGLE" = r() < 0.72 ? "META" : "GOOGLE";
    if (platform !== "ALL" && plat !== platform) continue;
    const values: Record<string, string> = {};
    let quality = 1;
    for (const d of dims) {
      const vocab = sampleVocab(d);
      // Skewed pick: early values are used by more ads, a few ads get "Other".
      const u = rng(`sample-${i}-${d.key}`)();
      const idx = Math.min(vocab.length - 1, Math.floor(Math.pow(u, 1.7) * vocab.length));
      const v = u > 0.96 ? OTHER : vocab[idx];
      values[d.key] = v;
      // Each value has a stable pseudo quality so some values clearly beat others.
      quality *= 1 + ((hash(`${d.key}:${v}`) % 61) - 30) / 150;
    }
    const spend = Math.round(1500 + Math.pow(rng(`sample-spend-${i}`)(), 2.2) * 38000);
    const noise = 0.85 + rng(`sample-noise-${i}`)() * 0.3;
    const roas = Math.max(0.4, Math.min(7, 2.4 * quality * noise));
    ads.push({ adId: `sample-ad-${i}`, creativeId: `sample-creative-${i}`, platform: plat, spend, revenue: Math.round(spend * roas), values });
  }
  return ads;
}

export function sampleTables(dims: DimensionDef[], platform: "ALL" | "META" | "GOOGLE" = "ALL"): { tables: DimensionTable[]; adCount: number } {
  const ads = buildSampleAds(dims, platform);
  const tables = dims.map((d) => {
    const tags = new Map(ads.map((a) => [a.creativeId, a.values[d.key]]));
    return rankDimension(d.key, d.label, ads, tags);
  });
  return { tables, adCount: ads.length };
}

export const SAMPLE_DIMENSIONS = BUILTIN_DIMENSIONS;
