/** Ready-made rules for products, creatives and ads. Pure data: safe on server and client. */
import type { Condition, RuleEntityType } from "./catalogues";

export type EntityActionType = "PAUSE" | "ENABLE" | "NOTIFY_ONLY";

export interface EntityRuleSettings {
  /** PRODUCT: never exclude a product whose revenue over the window reaches this. */
  protectRevenue?: { value: number; windowDays: number };
  /** PRODUCT: put products back once the conditions no longer hold. */
  autoReinclude?: boolean;
  /** Ignore items that spent less than this over the longest window. */
  minSpend?: number;
  /** How often the rule is checked, in hours. */
  runEveryHours?: number;
  preset?: string;
}

export interface EntityRuleDraft {
  name: string;
  entityType: RuleEntityType;
  conditions: Condition[];
  /** PRODUCT: PAUSE = exclude from ads, ENABLE = put back. CREATIVE/AD: PAUSE = pause. */
  actionType: EntityActionType;
  requireApproval: boolean;
  cooldownHours: number;
  notifyEmails: string[];
  platform: "META" | "GOOGLE" | null;
  exclusionCapPct: number | null;
  exemptions: string[];
  settings: EntityRuleSettings;
  /** Typed "NO APPROVAL" when approval is switched off (Admin only). */
  confirmText?: string;
}

export interface EntityTemplate { key: string; title: string; description: string; draft: EntityRuleDraft }

const base = (entityType: RuleEntityType): Omit<EntityRuleDraft, "name" | "conditions" | "actionType" | "settings"> => ({
  entityType, requireApproval: true, cooldownHours: 24, notifyEmails: [], platform: null, exclusionCapPct: null, exemptions: [],
});

export const RUN_FREQUENCIES: { hours: number; label: string }[] = [
  { hours: 1, label: "Every hour" },
  { hours: 6, label: "Every 6 hours" },
  { hours: 12, label: "Every 12 hours" },
  { hours: 24, label: "Once a day" },
  { hours: 168, label: "Once a week" },
];

export const ENTITY_TEMPLATES: Record<"PRODUCT" | "CREATIVE" | "AD", EntityTemplate[]> = {
  PRODUCT: [
    {
      key: "product-no-sales", title: "Stop spend on products with no sales",
      description: "If a product spent over ₹1,000 in 7 days and got no orders, keep it out of ads. Products that earn good revenue are never excluded.",
      draft: {
        ...base("PRODUCT"), name: "Exclude products spending with no orders", actionType: "PAUSE",
        conditions: [{ metric: "spend", op: "gt", value: 1000, windowDays: 7 }, { metric: "orders", op: "eq", value: 0, windowDays: 7 }],
        settings: { protectRevenue: { value: 5000, windowDays: 30 }, autoReinclude: false, minSpend: 1000, runEveryHours: 24 },
      },
    },
    {
      key: "product-low-roas", title: "Exclude products with low ROAS",
      description: "If a product's 14-day ROAS is below 1x after real spend, keep it out of ads until it recovers.",
      draft: {
        ...base("PRODUCT"), name: "Exclude low-ROAS products", actionType: "PAUSE", cooldownHours: 72,
        conditions: [{ metric: "spend", op: "gt", value: 2000, windowDays: 14 }, { metric: "roas", op: "lt", value: 1, windowDays: 14 }],
        settings: { protectRevenue: { value: 20000, windowDays: 30 }, autoReinclude: true, minSpend: 2000, runEveryHours: 24 },
      },
    },
    {
      key: "product-out-of-stock", title: "Exclude out-of-stock products",
      description: "If a product has no stock left, stop advertising it.",
      draft: {
        ...base("PRODUCT"), name: "Exclude out-of-stock products", actionType: "PAUSE", cooldownHours: 12,
        conditions: [{ metric: "stock", op: "eq", value: 0 }],
        settings: { autoReinclude: true, runEveryHours: 6 },
      },
    },
    {
      key: "product-restocked", title: "Put back restocked products",
      description: "When a product is back in stock, put it back into ads.",
      draft: {
        ...base("PRODUCT"), name: "Put back restocked products", actionType: "ENABLE", cooldownHours: 12,
        conditions: [{ metric: "stock", op: "gt", value: 0 }],
        settings: { runEveryHours: 6 },
      },
    },
  ],
  AD: [
    {
      key: "ad-poor-returns", title: "Pause ads with poor returns",
      description: "If an ad spent over ₹1,500 in 7 days and returned less than ₹1 per ₹1 spent, pause it.",
      draft: {
        ...base("AD"), name: "Pause underperforming ads", actionType: "PAUSE", cooldownHours: 72,
        conditions: [{ metric: "spend", op: "gt", value: 1500, windowDays: 7 }, { metric: "roas", op: "lt", value: 1, windowDays: 7 }],
        settings: { minSpend: 1500, runEveryHours: 24 },
      },
    },
    {
      key: "ad-out-of-stock", title: "Pause ads when the product is out of stock",
      description: "If the product an ad promotes has no stock left, pause the ad so you do not pay for clicks you cannot serve.",
      draft: {
        ...base("AD"), name: "Pause ads for out-of-stock products", actionType: "PAUSE", cooldownHours: 12,
        conditions: [{ metric: "linkedStock", op: "eq", value: 0 }],
        settings: { runEveryHours: 6 },
      },
    },
  ],
  CREATIVE: [
    {
      key: "creative-underperforming", title: "Pause underperforming creatives",
      description: "If a creative spent over ₹2,000 in 7 days and returned less than ₹1 per ₹1 spent, pause every ad that uses it.",
      draft: {
        ...base("CREATIVE"), name: "Pause underperforming creatives", actionType: "PAUSE", cooldownHours: 72,
        conditions: [{ metric: "spend", op: "gt", value: 2000, windowDays: 7 }, { metric: "roas", op: "lt", value: 1, windowDays: 7 }],
        settings: { minSpend: 2000, runEveryHours: 24 },
      },
    },
    {
      key: "creative-fatigue", title: "Flag tired creatives",
      description: "If people have seen a creative more than 4 times on average in 14 days, send me a heads-up.",
      draft: {
        ...base("CREATIVE"), name: "Creative fatigue heads-up", actionType: "NOTIFY_ONLY", cooldownHours: 168,
        conditions: [{ metric: "frequency", op: "gt", value: 4, windowDays: 14 }],
        settings: { runEveryHours: 24 },
      },
    },
  ],
};
