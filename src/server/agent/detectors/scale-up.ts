import { metricValue } from "@/server/rules/conditions";
import { MAX_AUTO_BUDGET_INCREASE_PCT } from "@/server/campaigns/guards";
import type { Card, DetectInput } from "../types";
import { evidence, lastDays, r2, rowOf, thresholdsFor } from "./common";

/** (c) Strong ROAS but spending its whole budget -> BUDGET_SHIFT toward. Respects the 50% guard and the daily cap. */
export function detectScaleUp(inp: DetectInput): Card[] {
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
    if (spend < inp.prefs.minSpendInr || purchases < 5 || roas == null || roas < inp.roasTarget * t.roasStrongFactor) continue;
    const spending = w.filter((d) => d.spend > 0);
    const capped = spending.filter((d) => d.spend >= c.dailyBudget! * 0.9).length;
    if (spending.length < Math.min(3, n) || capped / spending.length < t.dayShare) continue;
    const pct = Math.min(t.raisePct, MAX_AUTO_BUDGET_INCREASE_PCT);
    const to = Math.min(Math.round((c.dailyBudget * (1 + pct / 100)) / 10) * 10, Math.floor(c.dailyBudget * (1 + MAX_AUTO_BUDGET_INCREASE_PCT / 100)), inp.maxDailyBudget);
    if (to <= c.dailyBudget * 1.05) continue;
    const rows = spending.map((d) => rowOf(d.date, d.spend, d.purchases, d.purchaseValue, 0));
    out.push({
      key: `scale:${c.platform}:${c.externalId}`, kind: "BUDGET_SHIFT",
      entity: { type: "CAMPAIGN", platform: c.platform, externalId: c.externalId, name: c.name },
      change: { action: "SET_BUDGET", direction: "UP", from: c.dailyBudget, to }, savings: 0,
      evidence: evidence(inp.asOf, n, rows, [
        { label: "Return on ad spend", value: r2(roas), unit: "x" },
        { label: "Your target", value: r2(inp.roasTarget), unit: "x" },
        { label: "Days it used its whole budget", value: capped, unit: "days" },
        { label: "Daily budget now", value: c.dailyBudget, unit: "inr" },
        { label: "Suggested daily budget", value: to, unit: "inr" },
        { label: "Extra sales per day if ROAS holds (estimate)", value: Math.round((to - c.dailyBudget) * roas), unit: "inr" },
      ], "This card moves money toward a campaign that is doing well, so it does not count as a saving. The extra-sales figure is an estimate and assumes ROAS holds."),
      title: "", explanation: "", phrasedBy: "TEMPLATE",
    });
  }
  return out;
}
