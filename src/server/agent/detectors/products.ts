import type { Card, DetectInput } from "../types";
import { addDays } from "@/server/rules/conditions";
import { evidence, BASIS_WASTE, r2, rowOf, sumSavings, thresholdsFor, wasteOf } from "./common";

/** (d) Products that burn spend without sales, or that are out of stock while still being advertised -> PRODUCT_EXCLUDE. */
export function detectProducts(inp: DetectInput): Card[] {
  const t = thresholdsFor(inp.prefs);
  const n = inp.prefs.windowDays;
  const from = addDays(inp.asOf, -(n - 1));
  const minSpend = Math.max(500, inp.prefs.minSpendInr * t.zeroConvMult * 0.5);
  const out: Card[] = [];
  for (const p of inp.products) {
    const w = p.days.filter((d) => d.date >= from && d.date <= inp.asOf).sort((a, b) => a.date.localeCompare(b.date));
    const spend = w.reduce((a, d) => a + d.spend, 0);
    if (spend <= 0) continue;
    const purchases = w.reduce((a, d) => a + d.purchases, 0);
    const revenue = w.reduce((a, d) => a + d.revenue, 0);
    const outOfStock = p.inventory <= 0;
    const wasted = !outOfStock && purchases === 0 && spend >= minSpend;
    const lowRoas = !outOfStock && purchases > 0 && spend >= minSpend * 2 && revenue / spend < inp.roasTarget * 0.5;
    if (!outOfStock && !wasted && !lowRoas) continue;
    const rows = w.filter((d) => d.spend > 0).map((d) => rowOf(d.date, d.spend, d.purchases, d.revenue, outOfStock ? d.spend : wasteOf(d.spend, d.revenue, inp.roasTarget)));
    out.push({
      key: `product:${p.productId}`, kind: "PRODUCT_EXCLUDE",
      entity: { type: "PRODUCT", externalId: p.productId, name: p.title },
      change: { action: "EXCLUDE" }, savings: sumSavings(rows),
      evidence: evidence(inp.asOf, n, rows, [
        { label: "Spent on this product", value: r2(spend), unit: "inr" },
        { label: "Sales", value: purchases, unit: "count" },
        { label: "Units in stock", value: Math.max(0, p.inventory), unit: "count" },
        ...(!outOfStock ? [{ label: "Return on ad spend", value: r2(revenue / spend), unit: "x" as const }] : []),
      ], outOfStock ? "Estimate: the product has no stock, so every rupee spent on it in this window was wasted." : BASIS_WASTE),
      title: "", explanation: "", phrasedBy: "TEMPLATE",
    });
  }
  return out;
}
