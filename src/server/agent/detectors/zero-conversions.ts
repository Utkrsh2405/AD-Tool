import type { Card, DetectInput } from "../types";
import { evidence, BASIS_WASTE, lastDays, r2, rowOf, sumSavings, thresholdsFor, wasteOf } from "./common";

/** (a) Campaigns that spent real money and got no sales at all -> PAUSE. */
export function detectZeroConversions(inp: DetectInput): Card[] {
  const t = thresholdsFor(inp.prefs);
  const n = inp.prefs.windowDays;
  const minSpend = inp.prefs.minSpendInr * t.zeroConvMult;
  const out: Card[] = [];
  for (const c of inp.campaigns) {
    if (c.category === "BRANDING") continue;
    const w = lastDays(c.days, inp.asOf, n);
    const spend = w.reduce((a, d) => a + d.spend, 0);
    const purchases = w.reduce((a, d) => a + d.purchases, 0);
    const spendDays = w.filter((d) => d.spend > 0).length;
    if (purchases > 0 || spend < minSpend || spendDays < Math.min(3, n)) continue;
    const rows = w.filter((d) => d.spend > 0).map((d) => rowOf(d.date, d.spend, d.purchases, d.purchaseValue, wasteOf(d.spend, d.purchaseValue, inp.roasTarget)));
    out.push({
      key: `zero:${c.platform}:${c.externalId}`, kind: "PAUSE",
      entity: { type: "CAMPAIGN", platform: c.platform, externalId: c.externalId, name: c.name },
      change: { action: "PAUSE" }, savings: sumSavings(rows),
      evidence: evidence(inp.asOf, n, rows, [
        { label: "Spent", value: r2(spend), unit: "inr" },
        { label: "Sales", value: 0, unit: "count" },
        { label: "Days checked", value: n, unit: "days" },
      ], BASIS_WASTE),
      title: "", explanation: "", phrasedBy: "TEMPLATE",
    });
  }
  return out;
}
