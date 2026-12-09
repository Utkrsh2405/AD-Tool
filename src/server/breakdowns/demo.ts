import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { upsertBreakdowns, type BreakdownInput } from "./ingest";

const REGIONS = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Telangana", "West Bengal", "Uttar Pradesh", "Rajasthan", "Kerala"];
const AUDIENCES = ["Women 18-24", "Women 25-34", "Women 35-44", "Men 18-24", "Men 25-34", "Lookalike 1% buyers", "Interest: ethnic wear", "Retargeting 30d"];
const KEYWORDS = ["kurta set for women", "cotton kurti online", "ethnic wear sale", "party wear dress", "branded kurta", "free kurti", "cheap sarees", "designer lehenga", "men kurta pajama", "festive wear"];
const TERMS = ["buy kurta online india", "kurti under 500", "kurta set near me", "diy kurta pattern", "wedding lehenga rent", "ethnic dress women", "kurta jobs", "sale kurti", "silk saree price"];

function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: string) { let a = hash(seed); return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SPEC: { platform: "META" | "GOOGLE"; dimension: "AUDIENCE" | "REGION" | "KEYWORD" | "SEARCH_TERM"; keys: string[] }[] = [
  { platform: "META", dimension: "AUDIENCE", keys: AUDIENCES },
  { platform: "META", dimension: "REGION", keys: REGIONS },
  { platform: "GOOGLE", dimension: "KEYWORD", keys: KEYWORDS },
  { platform: "GOOGLE", dimension: "SEARCH_TERM", keys: TERMS },
];
// keys that deliberately convert badly so wasted-spend highlighting has something to show
const DUDS = new Set(["Men 18-24", "Rajasthan", "free kurti", "cheap sarees", "diy kurta pattern", "kurta jobs", "wedding lehenga rent"]);

/**
 * Lazy, idempotent, deterministic. Demo orgs only. Every campaign-day is split across keys by weights that sum to 0.9,
 * so a day's breakdown total can never exceed the campaign (and so the account) spend in InsightDaily.
 */
export async function ensureDemoBreakdowns(orgId: string): Promise<{ created: number }> {
  if (!(await orgHasDemoData(orgId))) return { created: 0 };
  const latest = await db.insightBreakdown.aggregate({ where: { orgId }, _max: { date: true } });
  const floorSince = new Date(Date.now() - 45 * 86400000);
  // Seed only days after the newest seeded day, so later visits fill in new days.
  const since = latest._max.date && latest._max.date.getTime() + 86400000 > floorSince.getTime() ? new Date(latest._max.date.getTime() + 86400000) : floorSince;
  const days = await db.insightDaily.findMany({
    where: { orgId, level: "CAMPAIGN", platform: { in: ["META", "GOOGLE"] }, date: { gte: since }, spend: { gt: 0 } },
    select: { platform: true, adAccountId: true, entityExtId: true, date: true, spend: true, clicks: true, impressions: true, purchases: true, purchaseValue: true },
  });
  const out: BreakdownInput[] = [];
  for (const d of days) {
    const date = d.date.toISOString().slice(0, 10);
    for (const s of SPEC.filter((x) => x.platform === d.platform)) {
      const r = rng(`${d.entityExtId}|${s.dimension}|${date}`);
      const raw = s.keys.map((k) => (DUDS.has(k) ? 0.5 : 1) * (0.4 + r()));
      const sum = raw.reduce((a, b) => a + b, 0);
      s.keys.forEach((k, i) => {
        const w = (raw[i] / sum) * 0.9;
        const dud = DUDS.has(k);
        out.push({
          orgId, platform: d.platform as "META" | "GOOGLE", accountRef: d.adAccountId, entityType: "CAMPAIGN", entityId: d.entityExtId,
          dimension: s.dimension, key: k, label: k, date,
          spend: Math.round(Number(d.spend) * w * 100) / 100,
          impressions: Math.floor(Number(d.impressions) * w),
          clicks: Math.floor(Number(d.clicks) * w * (dud ? 0.8 : 1)),
          conversions: dud ? 0 : Math.round(Number(d.purchases) * w * 100) / 100,
          revenue: dud ? 0 : Math.round(Number(d.purchaseValue) * w * 100) / 100,
        });
      });
    }
  }
  const { written } = await upsertBreakdowns(out);
  return { created: written };
}
