/**
 * Deterministic evidence for the Creative Agent. Every number the agent shows comes from here (computed in code from
 * AI Hooks tables). The AI model only phrases advice around these items and may cite them by id; it never supplies numbers.
 */
import type { DimensionTable } from "@/lib/ai-hooks/aggregate";
import type { Confidence } from "@/lib/ai-hooks/confidence";
import { OTHER } from "@/lib/ai-hooks/dimensions";

export type EvidenceKind = "WINNER" | "LOSER" | "TEST_MORE";

export interface EvidenceItem {
  id: string;
  kind: EvidenceKind;
  dimensionKey: string;
  dimensionLabel: string;
  value: string;
  roas: number;
  adsCount: number;
  spend: number;
  spendShare: number;
  confidence: Confidence;
  /** ROAS of all tagged spend in that dimension, for comparison. */
  baselineRoas: number;
}

export interface Evidence {
  items: EvidenceItem[];
  dimensionsUsed: number;
  taggedAds: number;
}

export const MAX_EVIDENCE = 12;

export function buildEvidence(tables: DimensionTable[]): Evidence {
  const items: EvidenceItem[] = [];
  let tagged = 0;
  let used = 0;
  for (const t of tables) {
    const rows = t.rows.filter((r) => r.value !== OTHER && r.roas !== null);
    if (rows.length < 2) continue; // nothing to compare against
    used++;
    tagged = Math.max(tagged, t.taggedAds);
    const spend = rows.reduce((n, r) => n + r.spend, 0);
    const revenue = rows.reduce((n, r) => n + r.revenue, 0);
    if (spend <= 0) continue;
    const base = revenue / spend;
    const mk = (kind: EvidenceKind, r: (typeof rows)[number]): EvidenceItem => ({
      id: `${kind[0]}-${t.key}-${r.value}`.toLowerCase().replace(/[^a-z0-9-]+/g, "_"),
      kind, dimensionKey: t.key, dimensionLabel: t.label, value: r.value, roas: r.roas as number,
      adsCount: r.adsCount, spend: r.spend, spendShare: r.spendShare, confidence: r.confidence, baselineRoas: base,
    });
    const sure = rows.filter((r) => r.confidence.level !== "LOW");
    const winner = sure.filter((r) => (r.roas as number) >= base * 1.1).sort((a, b) => (b.roas as number) - (a.roas as number))[0];
    const loser = sure.filter((r) => (r.roas as number) <= base * 0.85 && r.spendShare >= 0.05).sort((a, b) => (a.roas as number) - (b.roas as number))[0];
    const promising = rows
      .filter((r) => r.confidence.level === "LOW" && (r.roas as number) >= base * 1.25 && r.adsCount >= 1)
      .sort((a, b) => (b.roas as number) - (a.roas as number))[0];
    if (winner) items.push(mk("WINNER", winner));
    if (loser) items.push(mk("LOSER", loser));
    if (promising) items.push(mk("TEST_MORE", promising));
  }
  // Strongest signals first: more spend behind it, then bigger gap from average.
  items.sort((a, b) => b.spend - a.spend);
  return { items: items.slice(0, MAX_EVIDENCE), dimensionsUsed: used, taggedAds: tagged };
}

export function describeEvidence(e: EvidenceItem): string {
  const pct = Math.round(e.spendShare * 100);
  return `${e.dimensionLabel}: ${e.value}. Return ${e.roas.toFixed(1)}x (average ${e.baselineRoas.toFixed(1)}x) across ${e.adsCount} ad${e.adsCount === 1 ? "" : "s"}, ${pct}% of spend. ${e.confidence.label}.`;
}
