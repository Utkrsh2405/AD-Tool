import { addDays, windowDays, type DayMetrics } from "@/server/rules/conditions";
import type { AgentPrefs, Evidence, EvidenceFact, EvidenceRow, Thresholds } from "../types";

export const r2 = (n: number) => Math.round(n * 100) / 100;

export function thresholdsFor(p: AgentPrefs): Thresholds {
  switch (p.aggressiveness) {
    case "careful": return { zeroConvMult: 1.5, roasBelowFactor: 0.7, roasStrongFactor: 1.5, cutPct: 20, raisePct: 20, freqMax: 4.5, dayShare: 0.8 };
    case "bold": return { zeroConvMult: 0.75, roasBelowFactor: 1.0, roasStrongFactor: 1.15, cutPct: 40, raisePct: 45, freqMax: 3, dayShare: 0.6 };
    default: return { zeroConvMult: 1, roasBelowFactor: 0.85, roasStrongFactor: 1.3, cutPct: 30, raisePct: 30, freqMax: 3.5, dayShare: 0.7 };
  }
}

/** The `n` days ending on `asOf` (inclusive), oldest first; missing days are zero rows. */
export function lastDays(rows: DayMetrics[], asOf: string, n: number): DayMetrics[] {
  return windowDays(rows, addDays(asOf, 1), n);
}

/** Spend above what the ROAS target justifies for that day's revenue. Zero-sale days waste all of their spend. */
export function wasteOf(spend: number, revenue: number, target: number): number {
  if (spend <= 0) return 0;
  return r2(Math.max(0, spend - (target > 0 ? revenue / target : 0)));
}

export function rowOf(label: string, spend: number, purchases: number, revenue: number, saving: number): EvidenceRow {
  return { label, spend: r2(spend), purchases, revenue: r2(revenue), roas: spend > 0 ? r2(revenue / spend) : null, saving: r2(saving) };
}

export function sumSavings(rows: EvidenceRow[]): number {
  return r2(rows.reduce((a, r) => a + r.saving, 0));
}

export function evidence(asOf: string, days: number, rows: EvidenceRow[], facts: EvidenceFact[], basis: string): Evidence {
  return { window: { from: addDays(asOf, -(days - 1)), to: asOf, days }, rows, facts, basis };
}

export const BASIS_WASTE = "Estimate: for each day, the part of the spend that your ROAS target says the sales did not justify. Days with no sales count in full.";
