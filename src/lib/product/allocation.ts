/**
 * Allocation rule for Meta spend that cannot be tied to a product (non-catalog ads).
 *
 * RULE (documented, deterministic): for each calendar day, "unattributed spend" =
 *   account spend that day  -  spend already attributed to products by Meta's product_id breakdown (never below 0).
 * It is shared across the products that SOLD that day, in proportion to their Shopify line revenue that day.
 * Shares are rounded to paise with the largest-remainder method so the pieces add up to the total exactly.
 * Every allocated rupee is stored with isEstimated = true and no platform-reported purchases.
 * If nothing sold that day the spend stays unallocated (it is never spread over the whole catalogue).
 */
export function unattributedSpend(accountSpend: number, attributed: number): number {
  return Math.max(0, Math.round((accountSpend - attributed) * 100) / 100);
}

export function allocateSpend(total: number, weights: Record<string, number>): Record<string, number> {
  const ids = Object.keys(weights).filter((k) => weights[k] > 0 && Number.isFinite(weights[k]));
  const out: Record<string, number> = {};
  const totalPaise = Math.round(total * 100);
  const sumW = ids.reduce((s, k) => s + weights[k], 0);
  if (totalPaise <= 0 || ids.length === 0 || sumW <= 0) return out;
  const parts = ids.map((k) => {
    const exact = (totalPaise * weights[k]) / sumW;
    return { k, floor: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let left = totalPaise - parts.reduce((s, p) => s + p.floor, 0);
  [...parts]
    .sort((a, b) => b.frac - a.frac || (a.k < b.k ? -1 : 1))
    .forEach((p) => {
      if (left > 0) {
        p.floor += 1;
        left -= 1;
      }
    });
  for (const p of parts) if (p.floor > 0) out[p.k] = p.floor / 100;
  return out;
}
