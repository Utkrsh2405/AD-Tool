/** Pure automation model: no db / network imports so it can be unit-tested and used on the client. */
import { z } from "zod";

/** Indian mobile: optional +91 / 91 / 0 prefix, then 10 digits starting 6-9. Returns "+91XXXXXXXXXX" or null. */
export function normalizeIndianMobile(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "");
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
}

export const MAX_WHATSAPP_NUMBERS = 5;

/** Splits free text (commas, semicolons, new lines) and validates. Duplicates are removed. */
export function parseWhatsappNumbers(raw: string): { numbers: string[]; invalid: string[]; tooMany: boolean } {
  const parts = raw.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  const numbers: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    const n = normalizeIndianMobile(p);
    if (!n) invalid.push(p);
    else if (!numbers.includes(n)) numbers.push(n);
  }
  return { numbers, invalid, tooMany: numbers.length > MAX_WHATSAPP_NUMBERS };
}

export const RUN_FREQUENCIES = [
  { key: "EVERY_DAY", label: "Every day", hint: "Checked once a day, early morning IST." },
  { key: "EVERY_2_DAYS", label: "Every 2 days", hint: "Checked on alternate days." },
  { key: "WEEKLY", label: "Once a week", hint: "Checked once a week." },
] as const;
export type RunFrequency = (typeof RUN_FREQUENCIES)[number]["key"];

export const automationExtrasSchema = z.object({
  seeded: z.boolean().default(false),
  dailyReport: z.object({ enabled: z.boolean().default(false), recipients: z.array(z.string()).default([]) }).default({}),
  whatsapp: z
    .object({
      enabled: z.boolean().default(false),
      numbers: z.array(z.string()).max(MAX_WHATSAPP_NUMBERS).default([]),
      dailyReport: z.boolean().default(false),
      ownershipGroup: z.string().max(80).default(""),
    })
    .default({}),
  creative: z
    .object({
      stopLossAds: z.boolean().default(false),
      frequency: z.enum(["EVERY_DAY", "EVERY_2_DAYS", "WEEKLY"]).default("EVERY_DAY"),
      /** Allow the managed rules to act without asking. Off by default; needs Admin + typed confirmation. */
      autoApply: z.boolean().default(false),
    })
    .default({}),
});
export type AutomationExtras = z.infer<typeof automationExtrasSchema>;

export function parseExtras(raw: unknown): AutomationExtras {
  const r = automationExtrasSchema.safeParse(raw ?? {});
  return r.success ? r.data : automationExtrasSchema.parse({});
}

/* ---------- Budget presets (the two spec examples) ---------- */
export interface BudgetRuleForm {
  name: string;
  platform: "META" | "GOOGLE" | null;
  categories: ("PERFORMANCE" | "BRANDING" | "RETENTION")[];
  nameContains: string;
  direction: "INCREASE" | "DECREASE";
  roasOp: ">" | "<";
  roasValue: number;
  windowDays: number;
  changePct: number;
  /** Maximum daily budget a raise may reach. */
  maxBudget: number | null;
  /** Minimum daily budget a cut may reach (saved with the rule). */
  minBudget: number | null;
  requireApproval: boolean;
}

export interface BudgetPreset { key: string; title: string; description: string; form: BudgetRuleForm }

const baseForm = { platform: null, categories: ["PERFORMANCE"] as BudgetRuleForm["categories"], nameContains: "", requireApproval: true };
export const BUDGET_PRESETS: BudgetPreset[] = [
  {
    key: "budget-up-20",
    title: "Raise budget 20% when ROAS is strong",
    description: "If a campaign earns more than Rs 1.80 for every Rs 1 spent over the last 3 days, raise its daily budget by 20%, never above your maximum.",
    form: { ...baseForm, name: "Raise budget 20% if 3-day ROAS is above 1.8x", direction: "INCREASE", roasOp: ">", roasValue: 1.8, windowDays: 3, changePct: 20, maxBudget: 10000, minBudget: null },
  },
  {
    key: "budget-down-10",
    title: "Lower budget 10% when ROAS is weak",
    description: "If a campaign earns less than Rs 1 for every Rs 1 spent over the last 3 days, lower its daily budget by 10%, never below your minimum.",
    form: { ...baseForm, name: "Lower budget 10% if 3-day ROAS is below 1x", direction: "DECREASE", roasOp: "<", roasValue: 1, windowDays: 3, changePct: 10, maxBudget: null, minBudget: 500 },
  },
];

export function managedKeyForPreset(key: string): string {
  return `budget.${key}`;
}

export function validateBudgetForm(f: BudgetRuleForm, hardCap: number): string | null {
  if (!f.name.trim()) return "Give the rule a name.";
  if (f.name.length > 80) return "The name is too long.";
  if (!Number.isFinite(f.roasValue) || f.roasValue <= 0 || f.roasValue > 100) return "ROAS must be a number above 0.";
  if (!Number.isInteger(f.windowDays) || f.windowDays < 1 || f.windowDays > 30) return "Pick a lookback between 1 and 30 days.";
  if (!Number.isFinite(f.changePct) || f.changePct <= 0) return "Enter how much to change the budget, in percent.";
  if (f.direction === "DECREASE" && f.changePct >= 100) return "A budget cannot be lowered by 100% or more.";
  if (f.direction === "INCREASE") {
    if (f.maxBudget == null) return f.changePct > 50 ? "Raises above 50% need a maximum daily budget." : "Set a maximum daily budget so a raise can never run away.";
  }
  if (f.maxBudget != null && (f.maxBudget <= 0 || f.maxBudget > hardCap)) return `Maximum daily budget must be between 1 and ${hardCap}.`;
  if (f.minBudget != null && f.minBudget < 0) return "Minimum daily budget cannot be negative.";
  if (f.minBudget != null && f.maxBudget != null && f.minBudget >= f.maxBudget) return "Minimum must be lower than maximum.";
  return null;
}

/* ---------- Managed creative / ad rules ---------- */
export type ManagedKind = "autoPriceUpdate" | "pauseOutOfStockAds" | "stopLossCreatives" | "stopLossAds";

export interface ManagedRuleDef {
  kind: ManagedKind;
  managedKey: string;
  entityType: "CREATIVE" | "AD";
  name: string;
  actionType: "PAUSE" | "NOTIFY_ONLY";
  conditions: { metric: string; op: ">" | "<" | ">=" | "<="; value: number; window: string }[];
}

export const MANAGED_RULES: Record<ManagedKind, ManagedRuleDef> = {
  autoPriceUpdate: {
    kind: "autoPriceUpdate", managedKey: "creative.auto-price-update", entityType: "AD",
    name: "Keep out-of-stock and stale-price products out of dynamic ads", actionType: "NOTIFY_ONLY",
    conditions: [{ metric: "linkedStock", op: "<=", value: 0, window: "1d" }],
  },
  pauseOutOfStockAds: {
    kind: "pauseOutOfStockAds", managedKey: "creative.pause-oos-ads", entityType: "AD",
    name: "Pause ads whose product is out of stock", actionType: "PAUSE",
    conditions: [{ metric: "linkedStock", op: "<=", value: 0, window: "1d" }],
  },
  stopLossCreatives: {
    kind: "stopLossCreatives", managedKey: "creative.stoploss-creative", entityType: "CREATIVE",
    name: "Stop loss for creatives", actionType: "PAUSE",
    conditions: [{ metric: "spend", op: ">", value: 2000, window: "7d" }, { metric: "roas", op: "<", value: 1, window: "7d" }],
  },
  stopLossAds: {
    kind: "stopLossAds", managedKey: "creative.stoploss-ad", entityType: "AD",
    name: "Stop loss for ads", actionType: "PAUSE",
    conditions: [{ metric: "spend", op: ">", value: 1500, window: "3d" }, { metric: "roas", op: "<", value: 1, window: "3d" }],
  },
};

export function cooldownForFrequency(f: RunFrequency): number {
  return f === "EVERY_DAY" ? 24 : f === "EVERY_2_DAYS" ? 48 : 168;
}

export const APPROVAL_EXPLAINER =
  "Needs your approval: these rules only suggest changes. Nothing is paused or changed on your ad accounts until you approve it in Rules.";
