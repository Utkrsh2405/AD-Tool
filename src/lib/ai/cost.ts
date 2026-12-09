/** Pure cost helpers for the AI module. Prices are USD per million tokens (approximate). */
export const USD_INR = Number(process.env.AI_USD_INR) || 88;
export const DEFAULT_MODEL = "claude-sonnet-5-5";
export const DEFAULT_MONTHLY_CAP_INR = 500;

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}
interface Price {
  in: number;
  out: number;
}
const PRICES: Record<string, Price> = {
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-sonnet-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
};
const FALLBACK_PRICE: Price = { in: 5, out: 25 }; // pessimistic for unknown models

export function estimateCostInr(model: string, u: Usage): number {
  const p = PRICES[model] ?? FALLBACK_PRICE;
  const usd =
    (u.inputTokens * p.in +
      (u.cacheReadTokens ?? 0) * p.in * 0.1 +
      (u.cacheWriteTokens ?? 0) * p.in * 1.25 +
      u.outputTokens * p.out) /
    1e6;
  return Math.round(usd * USD_INR * 10000) / 10000;
}

/** Rough pre-call estimate (4 chars per token), used to refuse calls that would blow the cap. */
export function preflightCostInr(model: string, promptChars: number, maxTokens: number): number {
  return estimateCostInr(model, { inputTokens: Math.ceil(promptChars / 4), outputTokens: maxTokens });
}

export interface CapDecision {
  allowed: boolean;
  remainingInr: number;
  reason?: string;
}
export function checkCap(spentInr: number, capInr: number, estimateInr: number): CapDecision {
  const remainingInr = Math.max(0, capInr - spentInr);
  if (spentInr >= capInr) return { allowed: false, remainingInr: 0, reason: "Monthly AI budget used up." };
  if (spentInr + estimateInr > capInr)
    return { allowed: false, remainingInr, reason: "This request could go over the monthly AI budget." };
  return { allowed: true, remainingInr };
}

/** First instant of the current month in IST, as a UTC Date. */
export function monthStartIst(now = new Date()): Date {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 5.5 * 3600_000);
}
