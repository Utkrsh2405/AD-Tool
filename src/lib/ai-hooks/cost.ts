import { estimateCostInr } from "@/lib/ai/cost";

export interface TaggingEstimateInput {
  model: string;
  creatives: number;
  dimensions: number;
  /** Share of creatives that have a picture we can send (0..1). */
  withImageShare?: number;
}

/** Rough token budget per creative: one image ~1,600 tokens, fixed instructions, vocabulary per dimension, ad copy. */
export const TOKENS = { image: 1600, base: 450, perDimIn: 70, copy: 150, outBase: 60, perDimOut: 35 } as const;

export function estimateTagging(i: TaggingEstimateInput): { inputTokens: number; outputTokens: number; costInr: number } {
  const n = Math.max(0, Math.floor(i.creatives));
  const share = Math.min(1, Math.max(0, i.withImageShare ?? 1));
  const perIn = TOKENS.base + TOKENS.copy + i.dimensions * TOKENS.perDimIn + TOKENS.image * share;
  const perOut = TOKENS.outBase + i.dimensions * TOKENS.perDimOut;
  const inputTokens = Math.round(perIn * n);
  const outputTokens = perOut * n;
  return { inputTokens, outputTokens, costInr: estimateCostInr(i.model, { inputTokens, outputTokens }) };
}
