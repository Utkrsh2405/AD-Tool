/**
 * Confidence in a ranked row. COMPUTED from data volume only (how many ads and how much of the spend sit behind a
 * value). It is never taken from the AI model: a model can be sure and still be wrong about three small ads.
 */
export type ConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";

export interface Confidence {
  level: ConfidenceLevel;
  /** Filled dots out of 3. */
  dots: 1 | 2 | 3;
  label: "Very sure" | "Fairly sure" | "Not sure yet";
}

export const CONFIDENCE_RULES = {
  high: { minAds: 5, minSpendShare: 0.1 },
  medium: { minAds: 2, minSpendShare: 0.03 },
} as const;

/** spendShare is a fraction 0..1 of the spend of all tagged ads for that dimension. */
export function computeConfidence(adsCount: number, spendShare: number): Confidence {
  const n = Number.isFinite(adsCount) ? adsCount : 0;
  const s = Number.isFinite(spendShare) ? spendShare : 0;
  const { high, medium } = CONFIDENCE_RULES;
  if (n >= high.minAds && s >= high.minSpendShare) return { level: "HIGH", dots: 3, label: "Very sure" };
  if (n >= medium.minAds && s >= medium.minSpendShare) return { level: "MEDIUM", dots: 2, label: "Fairly sure" };
  return { level: "LOW", dots: 1, label: "Not sure yet" };
}

export const CONFIDENCE_EXPLAINER =
  "Dots show how much data is behind a row: how many ads use it and how much of your spend went to it. They do not come from the AI.";
