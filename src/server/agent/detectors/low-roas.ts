import { metricValue } from "@/server/rules/conditions";
import type { Card, DetectInput } from "../types";
import { evidence, BASIS_WASTE, lastDays, r2, rowOf, sumSavings, thresholdsFor, wasteOf } from "./common";

/** (b) ROAS below target on most days with enough spend -> BUDGET_SHIFT away (lower the daily budget). */
export function detectLowRoas(inp: DetectInput): Card[] {
  const t = thresholdsFor(inp.prefs);
  const n = inp.prefs.windowDays;
  const out: Card[] = [];
  for (const c of inp.campaigns) {
    if (c.category === "BRANDING") continue;
    if (!c.dailyBudget || c.dailyBudget <= 0) continue;
    const w = lastDays(c.days, inp.asOf, n);
    const spend = w.reduce((a, d) => a + d.spend, 0);
    const purchases = w.reduce((a, d) => a + d.purchases, 0);
    const roas = metricValue("roas", w);
    if (spend < inp.prefs.minSpendInr || purchases === 0 || roas == null || roas >= inp.roasTarget * t.roasBelowFactor) continue;
    const spending = w.filter((d) => d.spend > 0);
    const below = spending.filter((d) => d.purchaseValue / d.spend < inp.roasTarget).length;
    if (spending.length < Math.min(3, n) || below / spending.length < t.dayShare) continue;
    const to = Math.max(100, Math.round((c.dailyBudget * (1 - t.cutPct / 100)) / 10) * 10);
    if (to >= c.dailyBudget) continue;
    const rows = spending.map((d) => rowOf(d.date, d.spend, d.purchases, d.purchaseValue, wasteOf(d.spend, d.purchaseValue, inp.roasTarget)));
    out.push({
      key: `lowroas:${c.platform}:${c.externalId}`, kind: "BUDGET_SHIFT",
      entity: { type: "CAMPAIGN", platform: c.platform, externalId: c.externalId, name: c.name },
      change: { action: "SET_BUDGET", direction: "DOWN", from: c.dailyBudget, to }, savings: sumSavings(rows),
      evidence: evidence(inp.asOf, n, rows, [
        { label: "Return on ad spend", value: r2(roas), unit: "x" },
        { label: "Your target", value: r2(inp.roasTarget), unit: "x" },
        { label: "Days below target", value: below, unit: "days" },
        { label: "Spent", value: r2(spend), unit: "inr" },
        { label: "Daily budget now", value: c.dailyBudget, unit: "inr" },
        { label: "Suggested daily budget", value: to, unit: "inr" },
      ], BASIS_WASTE),
      title: "", explanation: "", phrasedBy: "TEMPLATE",
    });
  }
  return out;
}
