import { z } from "zod";

export const PRODUCT_AUDIENCES = ["Women", "Men", "Unisex"] as const;
const target = z.object({
  gender: z.enum(["ALL", "FEMALE", "MALE"]).default("ALL"),
  ageMin: z.number().int().min(13).max(65).default(18),
  ageMax: z.number().int().min(13).max(65).default(54),
});
export const ROTATION = ["OFF", "WEEKLY", "FORTNIGHTLY", "MONTHLY"] as const;
export const CHANNELS = ["META", "GOOGLE"] as const;
const chanFilter = z.object({ status: z.enum(["ALL", "ACTIVE", "PAUSED"]).default("ALL"), search: z.string().max(80).default("") });

export const campaignManagerConfigSchema = z.object({
  logoUrl: z.string().max(500).refine((v) => v === "" || /^https:\/\//.test(v) || v.startsWith("/api/assets/"), "Use a secure https link").default(""),
  defaultTargeting: z.object({ Women: target.default({}), Men: target.default({}), Unisex: target.default({}) }).default({}),
  attributionWindow: z.enum(["1d_click", "7d_click", "7d_click_1d_view", "28d_click"]).default("7d_click_1d_view"),
  textRotation: z.enum(ROTATION).default("OFF"),
  defaultFilters: z.object({ META: chanFilter.default({}), GOOGLE: chanFilter.default({}) }).default({}),
  excludedAudienceIds: z.array(z.string().max(40)).max(200).default([]),
  excludedSalesChannels: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  funnelManualIds: z.array(z.string().max(40)).max(5000).default([]),
  autoTagRules: z.array(z.object({ id: z.string().max(40), tagId: z.string().max(40), nameContains: z.string().trim().min(1).max(80) })).max(50).default([]),
});
export type CampaignManagerConfig = z.infer<typeof campaignManagerConfigSchema>;
export const CM_DEFAULTS: CampaignManagerConfig = campaignManagerConfigSchema.parse({});

export function parseCmConfig(raw: unknown): CampaignManagerConfig {
  const r = campaignManagerConfigSchema.safeParse(raw ?? {});
  if (r.success) return r.data;
  // Field-tolerant: keep every valid key, default only the bad ones.
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...CM_DEFAULTS };
  for (const [k, sch] of Object.entries(campaignManagerConfigSchema.shape)) {
    if (!(k in src)) continue;
    const f = (sch as { safeParse: (v: unknown) => { success: boolean; data?: unknown } }).safeParse(src[k]);
    if (f.success) out[k] = f.data;
  }
  const again = campaignManagerConfigSchema.safeParse(out);
  return again.success ? again.data : CM_DEFAULTS;
}
