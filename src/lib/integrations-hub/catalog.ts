import { z } from "zod";
import type { NotificationType } from "@prisma/client";
import { DISPLAY_CURRENCIES, type ReportCurrencyConfig } from "./currency";

export type TileId = "meta" | "google" | "snapchat" | "ga4" | "gtm" | "shopify" | "woocommerce" | "retail-pos" | "whatsapp" | "email";
export type RealSlug = "meta" | "google" | "shopify";

export interface TileDef {
  id: TileId;
  name: string;
  /** What it will do, in plain English. */
  blurb: string;
  /** Real connection (links to the existing flow) or an honest Soon tile. */
  real?: RealSlug;
  /** Set for tiles that link to an existing page instead of a connect flow. */
  href?: string;
  hrefLabel?: string;
}
export interface CategoryDef { id: string; title: string; blurb: string; tiles: TileDef[] }

export const CATEGORIES: CategoryDef[] = [
  { id: "ads", title: "Ad platforms", blurb: "Where your ads run.", tiles: [
    { id: "meta", name: "Meta (Facebook and Instagram)", blurb: "See ad spend and results, and manage campaigns.", real: "meta" },
    { id: "google", name: "Google Ads", blurb: "See Google Ads and Shopping results.", real: "google" },
    { id: "snapchat", name: "Snapchat Ads", blurb: "Bring Snapchat spend and results into the same reports." },
  ] },
  { id: "analytics", title: "Analytics", blurb: "Check what happens after the click.", tiles: [
    { id: "ga4", name: "Google Analytics 4", blurb: "Compare ad clicks with sessions and funnel steps on your site." },
    { id: "gtm", name: "Google Tag Manager", blurb: "Check that your tracking tags are set up right." },
  ] },
  { id: "store", title: "Store", blurb: "Your online shop.", tiles: [
    { id: "shopify", name: "Shopify", blurb: "See your orders and products.", real: "shopify" },
    { id: "woocommerce", name: "WooCommerce", blurb: "Read orders and products from a WordPress store." },
  ] },
  { id: "retail", title: "Offline and retail", blurb: "Your physical stores.", tiles: [
    { id: "retail-pos", name: "Store POS", blurb: "Add in-store sales so you can see online and offline together." },
  ] },
  { id: "messaging", title: "Messaging", blurb: "How AdPilot reaches you.", tiles: [
    { id: "whatsapp", name: "WhatsApp", blurb: "Alerts and daily digests on WhatsApp.", href: "/settings/whatsapp", hrefLabel: "Set up" },
    { id: "email", name: "Email", blurb: "Alerts and digests by email.", href: "/settings/notifications", hrefLabel: "Choose alerts" },
  ] },
];

export const SOON_TILE_IDS: TileId[] = CATEGORIES.flatMap((c) => c.tiles).filter((t) => !t.real && !t.href).map((t) => t.id);

export interface AppDef { id: string; name: string; blurb: string; href: string; status: "live" | "beta" | "soon" }
export const APPS: AppDef[] = [
  { id: "catalog-manager", name: "Catalog Manager", blurb: "Feeds, titles and product overrides.", href: "/catalog-manager", status: "live" },
  { id: "campaign-manager", name: "Campaign Manager", blurb: "Create, edit and pause campaigns.", href: "/campaign-manager", status: "live" },
  { id: "creative-manager", name: "Creative Manager", blurb: "See which ads and hooks work.", href: "/creative-manager", status: "live" },
  { id: "product-intelligence", name: "Product Intelligence", blurb: "Which products earn and which waste money.", href: "/product-intelligence", status: "beta" },
  { id: "bleed-agent", name: "Bleed Agent", blurb: "Finds wasted spend and suggests fixes.", href: "/campaign-manager/bleed-agent", status: "beta" },
  { id: "omni-analytics", name: "Omni Analytics", blurb: "Online and offline views together.", href: "/omni-analytics", status: "soon" },
];

/** WhatsApp alert preferences reuse the notification type names. */
export const WA_TYPES: { type: NotificationType; label: string; hint: string }[] = [
  { type: "ALERT", label: "Alerts", hint: "Something needs you now, like a budget running out." },
  { type: "WARNING", label: "Warnings", hint: "Something may need you soon." },
  { type: "ACTIVITY", label: "Activity", hint: "What changed, like a rule pausing an ad." },
  { type: "USER_ACTIVITY", label: "Team activity", hint: "What your teammates did." },
];

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const hubSchema = z.object({
  notifyMe: z.record(z.string(), z.string()).default({}), // tileId -> ISO time they asked
  reportCurrency: z.object({
    currency: z.enum(DISPLAY_CURRENCIES).default("INR"),
    inrPerUnit: z.number().positive().nullable().default(null),
    rateDate: date.nullable().default(null),
  }).default({}),
  whatsapp: z.object({
    numbers: z.array(z.string()).max(5).default([]),
    optInAlerts: z.boolean().default(false),
    optInDigests: z.boolean().default(false),
    optedInAt: z.string().nullable().default(null),
    prefs: z.record(z.string(), z.boolean()).default({}), // NotificationType -> on
  }).default({}),
});
export type HubConfig = z.infer<typeof hubSchema>;
export const HUB_KEY = "integrationsHub";

export function parseHub(raw: unknown): HubConfig {
  const r = hubSchema.safeParse(raw ?? {});
  return r.success ? r.data : hubSchema.parse({});
}
export function toReportCurrency(h: HubConfig): ReportCurrencyConfig {
  return h.reportCurrency;
}

/** +91 default for 10-digit Indian mobiles; otherwise must be full international form. Returns null if invalid. */
export function normalizePhone(input: string): string | null {
  const s = input.replace(/[\s()-]/g, "");
  if (/^[6-9]\d{9}$/.test(s)) return `+91${s}`;
  if (/^91[6-9]\d{9}$/.test(s)) return `+${s}`;
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  return null;
}
