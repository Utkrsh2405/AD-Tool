import type { Card, DetectInput } from "../types";
import { detectFrequency } from "./frequency";
import { detectLowRoas } from "./low-roas";
import { detectProducts } from "./products";
import { detectScaleUp } from "./scale-up";
import { detectZeroConversions } from "./zero-conversions";

export const MAX_CARDS = 10;
/** Product cards are capped so a big catalogue cannot crowd out campaign advice (stoploss has its own page for the long tail). */
export const MAX_PRODUCT_CARDS = 4;

/** Runs every allowed detector, keeps one card per item (most serious first), biggest saving first. */
export function buildCards(inp: DetectInput): Card[] {
  const a = inp.prefs.allow;
  const raw = [
    ...(a.pauses ? detectZeroConversions(inp) : []),
    ...(a.budgetShifts ? [...detectLowRoas(inp), ...detectScaleUp(inp)] : []),
    ...(a.productExclusions ? detectProducts(inp) : []),
    ...(a.creativeSwaps ? detectFrequency(inp) : []),
  ];
  // Priority per entity: pause > cut budget > raise budget > frequency/creative.
  const rank = (c: Card) => (c.kind === "PAUSE" || c.kind === "PRODUCT_EXCLUDE" ? 0 : c.kind === "BUDGET_SHIFT" ? (c.change.action === "SET_BUDGET" && c.change.direction === "DOWN" ? 1 : 2) : 3);
  const best = new Map<string, Card>();
  for (const c of raw) {
    const id = `${c.entity.type}:${c.entity.platform ?? ""}:${c.entity.externalId}`;
    const cur = best.get(id);
    if (!cur || rank(c) < rank(cur)) best.set(id, c);
  }
  const sorted = [...best.values()].sort((x, y) => y.savings - x.savings || x.key.localeCompare(y.key));
  let products = 0;
  return sorted.filter((c) => c.kind !== "PRODUCT_EXCLUDE" || ++products <= MAX_PRODUCT_CARDS).slice(0, MAX_CARDS);
}
