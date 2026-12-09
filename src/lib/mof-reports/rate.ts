/**
 * Funnel step rate. Returns null (shown as "-", not tracked) when the earlier step has no data or when the later step
 * is larger than the earlier one (view-through or conversion-based counts), since that would read as a rate over 100%.
 */
export function funnelRate(numerator: number, denominator: number): number | null {
  if (!(denominator > 0) || !(numerator >= 0) || numerator > denominator) return null;
  return numerator / denominator;
}
