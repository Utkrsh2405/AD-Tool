/**
 * Deterministic demo product-level ad data for BOTH platforms, plus the DB hooks that load / backfill / clear it.
 * Skewed on purpose so every quadrant, zero-revenue products and out-of-stock-with-revenue products exist.
 * Products are ranked by popularity (units30d desc, then shopifyId) and given a profile by rank.
 */
import { db } from "@/server/db";
import { upsertProductInsights, type ProductInsightInput } from "@/server/analytics/product-insights";
import { between, dayList, dowFactor, istDay, mulberry32, round2, DEMO_DAYS, type Rng } from "./generators-core";
import { isDemoConnection } from "./guard";

export type Profile = "HERO_OOS" | "BEST" | "GROWTH" | "POOR" | "LOW_VIS" | "ZERO_REV" | "NONE";
export interface GenProductRef { id: string; rank: number; price: number }

/** Rank -> profile. 8 hero products are later set out of stock. */
export function profileOfRank(rank: number): Profile {
  if (rank < 8) return "HERO_OOS";
  if (rank < 22) return "BEST";
  if (rank < 42) return "GROWTH";
  if (rank < 68) return "POOR";
  if (rank < 88) return "LOW_VIS";
  if (rank < 96) return "ZERO_REV";
  return "NONE";
}

const SPEC: Record<Profile, { spend: number; roas: number; metaShare: number }> = {
  HERO_OOS: { spend: 900, roas: 5.5, metaShare: 0.6 },
  BEST: { spend: 700, roas: 3.8, metaShare: 0.55 },
  GROWTH: { spend: 160, roas: 4.2, metaShare: 0.5 },
  POOR: { spend: 650, roas: 0.8, metaShare: 0.6 },
  LOW_VIS: { spend: 120, roas: 0.9, metaShare: 0.5 },
  ZERO_REV: { spend: 220, roas: 0, metaShare: 0.5 },
  NONE: { spend: 0, roas: 0, metaShare: 0 },
};

/** Account-level totals for one platform-day (from InsightDaily CAMPAIGN rows). */
export interface AccountDay { spend: number; value: number; purchases: number }
export type AccountDaily = Map<string, AccountDay>;
export const accountKey = (platform: "META" | "GOOGLE", day: string): string => `${platform}|${day}`;

/**
 * Product rows are ALLOCATED from the account's per-day platform totals: a deterministic 55-85% "catalog share" of that
 * day's spend is split across products by weight, and revenue/purchases are capped at the account's attributed totals.
 * Invariant: per day+platform, SUM(product spend|value|purchases) <= account spend|value|purchases.
 */
export function generateProductInsightRows(orgId: string, products: GenProductRef[], today: string, account: AccountDaily, nDays = DEMO_DAYS): ProductInsightInput[] {
  const days = dayList(today, nDays);
  const out: ProductInsightInput[] = [];
  const active = products.map((p) => ({ p, spec: SPEC[profileOfRank(p.rank)] })).filter((x) => x.spec.spend > 0);
  for (const platform of ["META", "GOOGLE"] as const) {
    const carry = new Map<string, { rev: number; n: number }>();
    const rngs = new Map(active.map(({ p }) => [p.id, mulberry32(900_000 + p.rank * 7919 + (platform === "META" ? 0 : 17))]));
    days.forEach((day, i) => {
      const dayRng = mulberry32(31_337 + i * 101 + (platform === "META" ? 1 : 2));
      const share0 = between(dayRng, 0.55, 0.85);
      const partial = i === nDays - 1 ? 0.5 : 1;
      // Always consume the per-product RNG so rows stay stable regardless of account data.
      const raws = active.flatMap(({ p, spec }) => {
        const r = rngs.get(p.id) as Rng;
        const quiet = r() < 0.12;
        const share = platform === "META" ? spec.metaShare : 1 - spec.metaShare;
        const w = spec.spend * share * (1 + (dowFactor(day) - 1) * 0.5) * partial * between(r, 0.7, 1.3);
        const roasN = between(r, 0.75, 1.25);
        const clickN = between(r, 0.85, 1.15);
        const hit = r() < 0.8;
        return quiet || w <= 0 ? [] : [{ p, spec, w, roasN, clickN, hit }];
      });
      const acc = account.get(accountKey(platform, day));
      if (!acc || acc.spend <= 0) return;
      const totalW = raws.reduce((t, x) => t + x.w, 0);
      if (totalW <= 0) return;
      const budget = acc.spend * share0;
      const rows = raws.map((x) => {
        const spend = budget * (x.w / totalW);
        return { ...x, spend, rev: spend * x.spec.roas * x.roasN };
      });
      // Purchases/value: accumulate fractional orders per product (account AOV) and book them when a whole order lands.
      const aov = acc.purchases > 0 && acc.value > 0 ? acc.value / acc.purchases : 0;
      const booked = rows.map((x) => {
        const c = carry.get(x.p.id) ?? { rev: 0, n: 0 };
        if (x.spec.roas > 0 && aov > 0) { c.rev += x.rev; c.n += x.rev / aov; }
        carry.set(x.p.id, c);
        const n = Math.floor(c.n);
        if (n < 1) return { n: 0, v: 0 };
        const v = c.rev; c.rev = 0; c.n -= n;
        return { n, v };
      });
      const vSum = booked.reduce((t, x) => t + x.v, 0);
      const k = vSum > acc.value * 0.9 ? (acc.value * 0.9) / vSum : 1;
      let over = booked.reduce((t, x) => t + x.n, 0) - acc.purchases;
      while (over > 0) { // clip purchases to the account's attributed purchases, trimming the largest bookings first
        let j = 0;
        booked.forEach((x, idx) => { if (x.n > booked[j].n) j = idx; });
        if (booked[j].n <= 0) break;
        booked[j].n -= 1; over -= 1;
        if (booked[j].n === 0) booked[j].v = 0;
      }
      rows.forEach((x, j) => {
        const purchases = booked[j].n;
        const spend = Math.floor(x.spend * 100) / 100;
        const cpm = platform === "META" ? 140 : 190;
        const impressions = Math.round((spend / cpm) * 1000);
        const clicks = Math.round(impressions * (platform === "META" ? 0.014 : 0.022) * x.clickN);
        out.push({
          orgId, platform, productId: x.p.id, sku: null, externalProductId: null, day,
          spend, impressions, clicks, purchases, purchaseValue: purchases === 0 ? 0 : Math.floor(booked[j].v * k * 100) / 100,
          isEstimated: platform === "META" && x.p.rank % 4 === 0,
        });
      });
    });
  }
  return out;
}

/** Per platform-day account totals (CAMPAIGN level = account total) for the org. */
export async function loadAccountDaily(orgId: string): Promise<AccountDaily> {
  const rows = await db.insightDaily.groupBy({
    by: ["platform", "date"], where: { orgId, level: "CAMPAIGN" },
    _sum: { spend: true, purchaseValue: true, purchases: true },
  });
  const m: AccountDaily = new Map();
  for (const r of rows) {
    if (r.platform !== "META" && r.platform !== "GOOGLE") continue;
    m.set(accountKey(r.platform, r.date.toISOString().slice(0, 10)), { spend: Number(r._sum.spend ?? 0), value: Number(r._sum.purchaseValue ?? 0), purchases: Number(r._sum.purchases ?? 0) });
  }
  return m;
}

/** Products of the org's DEMO stores, ranked by popularity. */
async function demoProducts(orgId: string) {
  const conns = await db.connection.findMany({ where: { orgId, platform: "SHOPIFY" }, select: { id: true, config: true } });
  const demoIds = conns.filter((c) => isDemoConnection(c)).map((c) => c.id);
  if (!demoIds.length) return [];
  const rows = await db.product.findMany({
    where: { store: { orgId, connectionId: { in: demoIds } }, status: "ACTIVE" },
    select: { id: true, shopifyId: true, minPrice: true, units30d: true },
  });
  return rows
    .sort((a, b) => b.units30d - a.units30d || (a.shopifyId < b.shopifyId ? -1 : 1))
    .map((p, rank) => ({ id: p.id, rank, price: Math.max(1, Number(p.minPrice)) }));
}

/**
 * Adds demo product-level insights to an already-loaded demo org WITHOUT touching other data, and sets stock to zero
 * for the 8 hero products so "out of stock but selling" exists. Safe to run repeatedly (replaces only demo product insights).
 */
export async function ensureProductInsightsForDemo(orgId: string): Promise<{ rows: number; products: number; outOfStock: number }> {
  const products = await demoProducts(orgId);
  if (!products.length) return { rows: 0, products: 0, outOfStock: 0 };
  await clearProductInsightsForDemo(orgId);
  const rows = generateProductInsightRows(orgId, products, istDay(new Date()), await loadAccountDaily(orgId), DEMO_DAYS);
  const { written } = await upsertProductInsights(rows);
  const oosIds = products.filter((p) => profileOfRank(p.rank) === "HERO_OOS").map((p) => p.id);
  await db.$transaction([
    db.variant.updateMany({ where: { productId: { in: oosIds } }, data: { inventoryQty: 0 } }),
    db.product.updateMany({ where: { id: { in: oosIds } }, data: { totalInventory: 0, inStockVariantPct: 0 } }),
  ]);
  return { rows: written, products: new Set(rows.map((r) => r.productId)).size, outOfStock: oosIds.length };
}

/** Removes product insights of the org's demo products only. */
export async function clearProductInsightsForDemo(orgId: string): Promise<number> {
  const conns = await db.connection.findMany({ where: { orgId, platform: "SHOPIFY" }, select: { id: true, config: true } });
  const demoIds = conns.filter((c) => isDemoConnection(c)).map((c) => c.id);
  if (!demoIds.length) return 0;
  const ids = (await db.product.findMany({ where: { store: { orgId, connectionId: { in: demoIds } } }, select: { id: true } })).map((x) => x.id);
  const r = await db.productInsightDaily.deleteMany({ where: { orgId, productId: { in: ids } } });
  return r.count;
}
