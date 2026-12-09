/** Pure metric helpers for Campaign Manager reports and performance pages (no DB, safe for client import). */

export type Plat = "META" | "GOOGLE";

export interface Sums {
  spend: number; impressions: number; clicks: number; purchases: number;
  purchaseValue: number; addToCart: number; initiateCheckout: number;
}
export interface Attr { orders: number; newCustomers: number; revenue: number }

export interface MetricRow extends Sums {
  key: string;
  name: string;
  parent?: string | null;
  status?: string | null;
  tag?: string | null;
  ctr: number | null; cpc: number | null; roas: number | null; cpa: number | null;
  cartRate: number | null; checkoutRate: number | null; purchaseRate: number | null; cvr: number | null;
  /** Orders that landed with UTMs pointing at this platform/campaign (store data, an estimate of attribution). */
  attrOrders: number | null; attrNew: number | null; attrReturning: number | null; attrRevenue: number | null;
  ncac: number | null; attrRoas: number | null; aov: number | null;
}

export const emptySums = (): Sums => ({ spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, addToCart: 0, initiateCheckout: 0 });
export function addSums(a: Sums, b: Sums): Sums {
  return {
    spend: a.spend + b.spend, impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks,
    purchases: a.purchases + b.purchases, purchaseValue: a.purchaseValue + b.purchaseValue,
    addToCart: a.addToCart + b.addToCart, initiateCheckout: a.initiateCheckout + b.initiateCheckout,
  };
}

export const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export function toMetricRow(meta: { key: string; name: string; parent?: string | null; status?: string | null; tag?: string | null }, s: Sums, attr?: Attr | null): MetricRow {
  return {
    ...meta, ...s,
    ctr: div(s.clicks, s.impressions), cpc: div(s.spend, s.clicks), roas: div(s.purchaseValue, s.spend), cpa: div(s.spend, s.purchases),
    cartRate: div(s.addToCart, s.clicks), checkoutRate: div(s.initiateCheckout, s.addToCart),
    purchaseRate: div(s.purchases, s.initiateCheckout), cvr: div(s.purchases, s.clicks),
    attrOrders: attr ? attr.orders : null,
    attrNew: attr ? attr.newCustomers : null,
    attrReturning: attr ? attr.orders - attr.newCustomers : null,
    attrRevenue: attr ? attr.revenue : null,
    ncac: attr ? div(s.spend, attr.newCustomers) : null,
    attrRoas: attr && attr.orders > 0 ? div(attr.revenue, s.spend) : null,
    aov: attr ? div(attr.revenue, attr.orders) : null,
  };
}

/** Which ad platform a UTM source points to (null = not an ad platform). */
export function utmPlatform(source: string | null | undefined): Plat | null {
  const s = (source ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/(^|[^a-z])(fb|ig)([^a-z]|$)|facebook|instagram|meta/.test(s)) return "META";
  if (/google|gads|adwords|youtube|pmax|performance.?max/.test(s)) return "GOOGLE";
  return null;
}

export type TrafficKind = "META_PAID" | "GOOGLE_PAID" | "OTHER_TAGGED" | "UNTAGGED";
export function classifyTraffic(source: string | null | undefined, medium: string | null | undefined): TrafficKind {
  const p = utmPlatform(source);
  const m = (medium ?? "").toLowerCase();
  if (p && !/organic|referral/.test(m)) return p === "META" ? "META_PAID" : "GOOGLE_PAID";
  if ((source ?? "").trim()) return "OTHER_TAGGED";
  return "UNTAGGED";
}
export const TRAFFIC_LABEL: Record<TrafficKind, string> = {
  META_PAID: "Meta ads (paid)", GOOGLE_PAID: "Google ads (paid)",
  OTHER_TAGGED: "Other tagged links (email, WhatsApp, influencers...)", UNTAGGED: "Organic, direct or untagged",
};

/** Creative types shown in Creative Analysis. */
export type CreativeBucket = "Smart Carousel" | "Video" | "Newsfeed" | "Other";
export const CREATIVE_BUCKETS: CreativeBucket[] = ["Smart Carousel", "Video", "Newsfeed", "Other"];
export function creativeBucket(kind: string | null | undefined): CreativeBucket {
  switch ((kind ?? "").toUpperCase()) {
    case "CAROUSEL": case "CATALOG": return "Smart Carousel";
    case "VIDEO": return "Video";
    case "IMAGE": return "Newsfeed";
    default: return "Other";
  }
}

/** Slug so a campaign name ("Prospecting | Broad | Kurta Sets") matches the usual UTM spelling ("prospecting_broad_kurta_sets"). */
export function normalizeCampaignKey(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
export function normalizeState(s: string | null | undefined): string {
  const t = (s ?? "").trim();
  return t ? t.replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, "and") : "Unknown";
}
export const parsePlatform = (v: string | string[] | undefined | null): Plat => ((Array.isArray(v) ? v[0] : v) === "GOOGLE" ? "GOOGLE" : "META");
