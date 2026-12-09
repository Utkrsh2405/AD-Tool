import { metricValue } from "@/server/rules/conditions";
import type { Card, DetectInput } from "../types";
import { evidence, BASIS_WASTE, lastDays, r2, rowOf, sumSavings, thresholdsFor, wasteOf } from "./common";

/** (e) People see the ads too often -> CREATIVE_SWAP when click-through is also falling, else FREQUENCY. */
export function detectFrequency(inp: DetectInput): Card[] {
  const t = thresholdsFor(inp.prefs);
  const n = Math.max(inp.prefs.windowDays, 5);
  const out: Card[] = [];
  for (const c of inp.campaigns) {
    const w = lastDays(c.days, inp.asOf, n);
    const spend = w.reduce((a, d) => a + d.spend, 0);
    const freq = metricValue("frequency", w);
    if (spend < inp.prefs.minSpendInr || freq == null || freq < t.freqMax) continue;
    const half = Math.floor(n / 2);
    const ctrOld = metricValue("ctr", w.slice(0, half));
    const ctrNew = metricValue("ctr", w.slice(half));
    const falling = ctrOld != null && ctrNew != null && ctrOld > 0 && ctrNew < ctrOld * 0.85;
    const rows = w.filter((d) => d.spend > 0 && (d.frequency ?? 0) >= t.freqMax).map((d) => rowOf(d.date, d.spend, d.purchases, d.purchaseValue, wasteOf(d.spend, d.purchaseValue, inp.roasTarget)));
    if (rows.length === 0) continue;
    out.push({
      key: `freq:${c.platform}:${c.externalId}`, kind: falling ? "CREATIVE_SWAP" : "FREQUENCY",
      entity: { type: "CAMPAIGN", platform: c.platform, externalId: c.externalId, name: c.name },
      change: { action: "REVIEW" }, savings: sumSavings(rows),
      evidence: evidence(inp.asOf, n, rows, [
        { label: "Times each person saw your ads", value: r2(freq), unit: "x" },
        { label: "Comfort limit", value: r2(t.freqMax), unit: "x" },
        { label: "Spent", value: r2(spend), unit: "inr" },
        ...(falling && ctrOld != null && ctrNew != null ? [{ label: "Click rate earlier in the window", value: r2(ctrOld), unit: "pct" as const }, { label: "Click rate recently", value: r2(ctrNew), unit: "pct" as const }] : []),
      ], BASIS_WASTE + " Only days when ads were shown too often are counted."),
      title: "", explanation: "", phrasedBy: "TEMPLATE",
    });
  }
  return out;
}
