import { estimateCostInr, DEFAULT_MODEL } from "@/lib/ai/cost";

export const BATCH_SIZE = 20;
export const MAX_PRODUCTS_PER_RUN = 400;
const OUT_TOKENS_PER_PRODUCT = 45;
const INPUT_OVERHEAD_TOKENS = 350; // instructions + schema per call
const INPUT_TOKENS_PER_PRODUCT = 70;

export interface TitleCostEstimate {
  products: number;
  batches: number;
  inputTokens: number;
  outputTokens: number;
  costInr: number;
  capInr: number;
  spentInr: number;
  remainingInr: number;
  withinCap: boolean;
}

export function estimateTitleRun(opts: { products: number; model?: string; capInr: number; spentInr: number; configured: boolean }): TitleCostEstimate {
  const products = Math.max(0, Math.floor(opts.products));
  const batches = Math.ceil(products / BATCH_SIZE);
  const inputTokens = batches * INPUT_OVERHEAD_TOKENS + products * INPUT_TOKENS_PER_PRODUCT;
  const outputTokens = products * OUT_TOKENS_PER_PRODUCT;
  // Without a key the run uses the free built-in sample builder.
  const costInr = opts.configured ? estimateCostInr(opts.model ?? DEFAULT_MODEL, { inputTokens, outputTokens }) : 0;
  const remainingInr = Math.max(0, opts.capInr - opts.spentInr);
  return { products, batches, inputTokens, outputTokens, costInr, capInr: opts.capInr, spentInr: opts.spentInr, remainingInr, withinCap: costInr <= remainingInr };
}
