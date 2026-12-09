/** Pure types shared by the Bleed Agent detectors, phrasing, server code and UI. No imports from db/network. */
import type { DayMetrics } from "@/server/rules/conditions";

export type Aggressiveness = "careful" | "balanced" | "bold";
export type RecKind = "BUDGET_SHIFT" | "PAUSE" | "CREATIVE_SWAP" | "PRODUCT_EXCLUDE" | "FREQUENCY";

export interface AgentPrefs {
  aggressiveness: Aggressiveness;
  allow: { budgetShifts: boolean; pauses: boolean; creativeSwaps: boolean; productExclusions: boolean };
  /** Minimum spend (INR) in the look-back window before the agent will say anything about an item. */
  minSpendInr: number;
  /** Look-back window in days. */
  windowDays: number;
  /** When true (default) every change waits for a person to approve it in Rules. */
  requireApproval: boolean;
  /** Overrides the ROAS target from Targets. Null = use Targets (or the fallback). */
  roasTarget: number | null;
}

export const DEFAULT_PREFS: AgentPrefs = {
  aggressiveness: "balanced",
  allow: { budgetShifts: true, pauses: true, creativeSwaps: true, productExclusions: true },
  minSpendInr: 2000,
  windowDays: 5,
  requireApproval: true,
  roasTarget: null,
};

export interface Thresholds {
  /** zero-conversion spend threshold = minSpend * this */
  zeroConvMult: number;
  /** a campaign is "below target" when ROAS < target * this */
  roasBelowFactor: number;
  /** a campaign is "strong" when ROAS >= target * this */
  roasStrongFactor: number;
  cutPct: number;
  raisePct: number;
  freqMax: number;
  /** share of days that must agree (below target / capped by budget) */
  dayShare: number;
}

export interface EvidenceRow {
  label: string; // a date (YYYY-MM-DD)
  spend: number;
  purchases: number;
  revenue: number;
  roas: number | null;
  /** Spend that did not earn its keep that day. The card's projected savings is the sum of these. */
  saving: number;
}

export interface EvidenceFact {
  label: string;
  value: number;
  unit: "inr" | "x" | "count" | "pct" | "days";
}

export interface Evidence {
  window: { from: string; to: string; days: number };
  rows: EvidenceRow[];
  facts: EvidenceFact[];
  /** Plain-English line on how the saving was worked out. */
  basis: string;
}

export type CardChange =
  | { action: "PAUSE" }
  | { action: "SET_BUDGET"; direction: "DOWN" | "UP"; from: number; to: number }
  | { action: "EXCLUDE" }
  | { action: "REVIEW" };

export interface CardEntity {
  type: "CAMPAIGN" | "PRODUCT";
  platform?: "META" | "GOOGLE";
  externalId: string;
  name: string;
}

export interface Card {
  key: string;
  kind: RecKind;
  entity: CardEntity;
  change: CardChange;
  /** Always equals the sum of evidence.rows[].saving (rounded to paise). */
  savings: number;
  evidence: Evidence;
  title: string;
  explanation: string;
  phrasedBy: "TEMPLATE" | "AI";
}

export interface CampaignFacts {
  platform: "META" | "GOOGLE";
  externalId: string;
  name: string;
  dailyBudget: number | null;
  /** BRANDING campaigns are not judged on sales, so ROAS-based detectors skip them. */
  category?: string;
  days: DayMetrics[];
}

export interface ProductFacts {
  productId: string;
  title: string;
  inventory: number;
  days: { date: string; spend: number; purchases: number; revenue: number }[];
}

export interface DetectInput {
  /** Latest day with data. Windows end on this day (inclusive). */
  asOf: string;
  prefs: AgentPrefs;
  roasTarget: number;
  maxDailyBudget: number;
  campaigns: CampaignFacts[];
  products: ProductFacts[];
}
