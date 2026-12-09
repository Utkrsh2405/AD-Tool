import { z } from "zod";

const pct = z.number().min(0).max(1000);
export const orgSettingsSchema = z.object({
  attributionWindow: z.enum(["1d_click", "7d_click", "7d_click_1d_view", "28d_click"]).default("7d_click_1d_view"),
  reportCurrency: z.enum(["INR", "USD"]).default("INR"),
  quadrants: z
    .object({
      roasHigh: z.number().min(0).max(100).default(3),
      spendHighPct: pct.default(50),
      minSpendInr: z.number().min(0).default(500),
    })
    .default({}),
  funnel: z
    .object({
      topPct: pct.default(60),
      midPct: pct.default(25),
      bottomPct: pct.default(15),
    })
    .default({}),
  ai: z
    .object({
      monthlyCapInr: z.number().min(0).max(1_000_000).default(500),
    })
    .default({}),
  creativeAutomation: z
    .object({
      autoPriceUpdate: z.boolean().default(false),
      pauseOutOfStockAds: z.boolean().default(false),
      stopLossCreatives: z.boolean().default(false),
      frequencyCap: z.boolean().default(false),
    })
    .default({}),
});
export type OrgSettingsData = z.infer<typeof orgSettingsSchema>;
export type OrgSettingsPatch = {
  [K in keyof OrgSettingsData]?: OrgSettingsData[K] extends object ? Partial<OrgSettingsData[K]> : OrgSettingsData[K];
};

export const ORG_SETTINGS_DEFAULTS: OrgSettingsData = orgSettingsSchema.parse({});

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function merge(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] = isObj(v) && isObj(cur) ? merge(cur, v) : v;
  }
  return out;
}

/** Parses stored JSON tolerantly: invalid stored data falls back to defaults. */
export function parseStored(raw: unknown): OrgSettingsData {
  const r = orgSettingsSchema.safeParse(raw ?? {});
  return r.success ? r.data : ORG_SETTINGS_DEFAULTS;
}

/** Deep-merges patch over current and validates; throws ZodError on invalid input. */
export function applyPatch(current: OrgSettingsData, patch: unknown): OrgSettingsData {
  return orgSettingsSchema.parse(merge(current as unknown as Record<string, unknown>, isObj(patch) ? patch : {}));
}
