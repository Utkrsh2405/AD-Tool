/** Pure demo InsightDaily rows. Built bottom-up (ad -> ad set -> campaign) so every level adds up. */
import type { Rng } from "./generators-core";
import { between, dayList, dowFactor, festiveFactor, round2, stoch } from "./generators-core";
import type { CampaignSpec } from "./generators-ads";
import type { GenProduct } from "./products";

export interface InsightRow {
  level: "CAMPAIGN" | "ADSET" | "AD";
  platform: "META" | "GOOGLE";
  entityExtId: string;
  campaignExtId: string;
  creativeExtId: string | null;
  productExtId: string | null;
  day: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
  addToCart: number;
  initiateCheckout: number;
  videoViews3s: number;
  frequency: number | null;
}

type Acc = Pick<InsightRow, "spend" | "impressions" | "reach" | "clicks" | "linkClicks" | "purchases" | "purchaseValue" | "addToCart" | "initiateCheckout" | "videoViews3s"> & { fImp: number; fSum: number };
const zero = (): Acc => ({ spend: 0, impressions: 0, reach: 0, clicks: 0, linkClicks: 0, purchases: 0, purchaseValue: 0, addToCart: 0, initiateCheckout: 0, videoViews3s: 0, fImp: 0, fSum: 0 });
function add(a: Acc, b: Acc) {
  a.spend += b.spend; a.impressions += b.impressions; a.reach += b.reach; a.clicks += b.clicks; a.linkClicks += b.linkClicks;
  a.purchases += b.purchases; a.purchaseValue += b.purchaseValue; a.addToCart += b.addToCart; a.initiateCheckout += b.initiateCheckout;
  a.videoViews3s += b.videoViews3s; a.fImp += b.fImp; a.fSum += b.fSum;
}
function toRow(a: Acc, base: Omit<InsightRow, "spend" | "impressions" | "reach" | "clicks" | "linkClicks" | "purchases" | "purchaseValue" | "addToCart" | "initiateCheckout" | "videoViews3s" | "frequency">): InsightRow {
  return {
    ...base, spend: round2(a.spend), impressions: a.impressions, reach: a.reach, clicks: a.clicks, linkClicks: a.linkClicks,
    purchases: a.purchases, purchaseValue: round2(a.purchaseValue), addToCart: a.addToCart, initiateCheckout: a.initiateCheckout,
    videoViews3s: a.videoViews3s, frequency: a.fImp > 0 ? Math.round((a.fSum / a.fImp) * 1000) / 1000 : null,
  };
}

export function generateInsights(r: Rng, specs: CampaignSpec[], today: string, products: GenProduct[], nDays = 90): InsightRow[] {
  const days = dayList(today, nDays);
  const out: InsightRow[] = [];
  for (const c of specs) {
    const isMeta = c.platform === "META";
    const retarget = /retarget|retention/i.test(c.name);
    for (let i = c.from; i <= Math.min(c.to, nDays - 1); i++) {
      const day = days[i];
      const partial = i === nDays - 1 ? 0.5 : 1;
      const isFestiveCamp = c.key === "m10";
      const dayMult = (1 + (dowFactor(day) - 1) * 0.5) * (isFestiveCamp ? 1 : 1 + (festiveFactor(i, nDays) - 1) * 0.5) * partial;
      const campAcc = zero();
      for (const s of c.adSets) {
        const setAcc = zero();
        for (const ad of s.ads) {
          const t = ad.fatigue ? Math.max(0, (i - (nDays - 22)) / 21) : 0;
          const spend = c.dailySpend * s.share * 0.5 * dayMult * between(r, 0.85, 1.15);
          const ctr = (c.ctr / 100) * (1 - 0.4 * t) * between(r, 0.92, 1.08);
          const roas = c.baseRoas * s.roas * (1 - 0.3 * t) * between(r, 0.9, 1.1) * (isFestiveCamp ? 1 : 1 + (festiveFactor(i, nDays) - 1) * 0.08);
          const impressions = Math.round((spend / c.cpm) * 1000);
          const clicks = Math.round(impressions * ctr);
          const purchases = s.roas === 0 ? 0 : stoch(r, (spend * roas) / c.aov);
          const freq = isMeta ? (retarget ? 2.4 : 1.4) + 0.3 * between(r, 0, 1) + 2.8 * t : null;
          const a: Acc = {
            spend, impressions, reach: freq ? Math.round(impressions / freq) : 0, clicks, linkClicks: Math.round(clicks * 0.85),
            purchases, purchaseValue: purchases * c.aov * between(r, 0.88, 1.12), addToCart: Math.round(clicks * 0.07),
            initiateCheckout: Math.round(clicks * 0.035), videoViews3s: ad.kind === "VIDEO" ? Math.round(impressions * 0.3) : 0,
            fImp: freq ? impressions : 0, fSum: freq ? freq * impressions : 0,
          };
          out.push(toRow(a, { level: "AD", platform: c.platform, entityExtId: ad.extId, campaignExtId: c.extId, creativeExtId: ad.creativeExtId, productExtId: null, day }));
          add(setAcc, a);
        }
        out.push(toRow(setAcc, { level: "ADSET", platform: c.platform, entityExtId: s.extId, campaignExtId: c.extId, creativeExtId: null, productExtId: null, day }));
        add(campAcc, setAcc);
      }
      out.push(toRow(campAcc, { level: "CAMPAIGN", platform: c.platform, entityExtId: c.extId, campaignExtId: c.extId, creativeExtId: null, productExtId: null, day }));

      // Google Shopping: product-level rows share ~70% of the campaign's day across the top sellers.
      if (c.key === "g2") {
        const top = products.filter((p) => p.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, 25);
        const tw = top.reduce((s, p) => s + p.weight, 0);
        for (const p of top) {
          const share = (p.weight / tw) * 0.7;
          const spend = campAcc.spend * share;
          const clicks = Math.round(campAcc.clicks * share);
          const purchases = stoch(r, (campAcc.purchases * share) * between(r, 0.8, 1.2));
          out.push({
            level: "AD", platform: "GOOGLE", entityExtId: `demo-gp-${p.idx}`, campaignExtId: c.extId, creativeExtId: null, productExtId: p.variants[0].sku, day,
            spend: round2(spend), impressions: Math.round(campAcc.impressions * share), reach: 0, clicks, linkClicks: clicks, purchases,
            purchaseValue: round2(purchases * p.minPrice * between(r, 0.95, 1.2)), addToCart: 0, initiateCheckout: 0, videoViews3s: 0, frequency: null,
          });
        }
      }
    }
  }
  return out;
}
