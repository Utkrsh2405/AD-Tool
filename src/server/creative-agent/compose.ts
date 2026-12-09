import { z } from "zod";
import type { Evidence, EvidenceItem } from "./evidence";

export const briefSchema = z.object({
  headline: z.string().min(1).max(220),
  recommendations: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        action: z.string().min(1).max(450),
        why: z.string().min(1).max(450),
        priority: z.enum(["high", "medium", "low"]),
        evidenceIds: z.array(z.string()).min(1).max(4),
      }),
    )
    .min(1)
    .max(6),
});
export type BriefOutput = z.infer<typeof briefSchema>;

export interface ResolvedRecommendation {
  title: string;
  action: string;
  why: string;
  priority: "high" | "medium" | "low";
  evidence: EvidenceItem[];
}
export interface ResolvedBrief {
  headline: string;
  recommendations: ResolvedRecommendation[];
}

/** Deterministic wording built straight from the evidence. Used as the no-key sample and as the fallback. */
export function sampleBrief(ev: Evidence): BriefOutput {
  const recs: BriefOutput["recommendations"] = [];
  const order: Record<EvidenceItem["kind"], number> = { WINNER: 0, LOSER: 1, TEST_MORE: 2 };
  // Keep the headline honest: reserve room for the first loser and test so every kind that is named can be shown.
  const sorted = [...ev.items].sort((a, b) => order[a.kind] - order[b.kind]);
  const must = [sorted.find((i) => i.kind === "WINNER"), sorted.find((i) => i.kind === "LOSER"), sorted.find((i) => i.kind === "TEST_MORE")].filter((x): x is EvidenceItem => Boolean(x));
  const picked = new Set(must);
  for (const e of sorted) if (picked.size < 6) picked.add(e);
  for (const e of sorted.filter((i) => picked.has(i))) {
    const dim = e.dimensionLabel.toLowerCase();
    if (e.kind === "WINNER") {
      recs.push({ title: `Make more "${e.value}" creatives`, action: `Brief your next batch of creatives around ${dim}: ${e.value}.`, why: `Ads with this ${dim} earn more than your average and there is enough data behind it.`, priority: "high", evidenceIds: [e.id] });
    } else if (e.kind === "LOSER") {
      recs.push({ title: `Go easy on "${e.value}"`, action: `Make fewer new creatives with ${dim}: ${e.value}, and move that budget to your better styles.`, why: `This style takes a real share of spend but earns less than your average.`, priority: "medium", evidenceIds: [e.id] });
    } else {
      recs.push({ title: `Test "${e.value}" with a few more ads`, action: `Make two or three more ads with ${dim}: ${e.value} before deciding.`, why: `It looks promising, but too few ads use it to be sure yet.`, priority: "low", evidenceIds: [e.id] });
    }
  }
  const win = ev.items.find((i) => i.kind === "WINNER");
  const lose = ev.items.find((i) => i.kind === "LOSER");
  const headline = win && lose ? `This week: lean into "${win.value}" and ease off "${lose.value}".` : win ? `This week: lean into "${win.value}".` : "This week: gather more data before changing direction.";
  return { headline, recommendations: recs.length ? recs : [{ title: "Tag more creatives", action: "Tag more of your creatives so there is enough data to compare.", why: "There is not enough tagged spend yet to find clear winners.", priority: "low", evidenceIds: ev.items[0] ? [ev.items[0].id] : ["none"] }] };
}

/**
 * Attaches the code-computed evidence to each recommendation. Citations the model made up are dropped, and a
 * recommendation left with no valid citation is removed: advice that cannot point at numbers is not shown.
 */
const B = String.fromCharCode(92) + "b";
const NUMBERISH = new RegExp("[0-9]|" + B + "(zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|lakhs?|crores?|million|half|double|doubled|triple|twice|percent)" + B, "i");
const MORE = new RegExp(B + "(more|double|scale|increase|raise|boost|lean into|invest)" + B, "i");
const LESS = new RegExp(B + "(fewer|less|ease off|go easy|stop|avoid|cut|reduce|drop|pause)" + B, "i");

/** Evidence values are founder/ad text; the model sees them quoted and in a safe charset only. */
export function safeValue(v: string): string {
  return v.replace(/[^A-Za-z0-9 &'_\-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** True when the wording states a number, or pushes the opposite way to the evidence kind. Values the founder named are not wording. */
export function wordingIsUnsafe(text: string, evidence: EvidenceItem[]): boolean {
  let t = text;
  for (const e of evidence) { if (e.value) t = t.split(e.value).join(" "); t = t.split(e.dimensionLabel).join(" "); }
  if (NUMBERISH.test(t)) return true;
  const kind = evidence[0]?.kind;
  if (kind === "WINNER") return LESS.test(t);
  if (kind === "LOSER") return MORE.test(t);
  if (kind === "TEST_MORE") return MORE.test(t) && /(everything|all)/i.test(t);
  return false;
}

const PRIORITY: Record<EvidenceItem["kind"], "high" | "medium" | "low"> = { WINNER: "high", LOSER: "medium", TEST_MORE: "low" };

/**
 * Attaches the code-computed evidence to each recommendation. Citations the model made up are dropped, and a
 * recommendation left with no valid citation is removed: advice that cannot point at numbers is not shown.
 * Wording that states a number or contradicts the cited evidence is replaced by deterministic wording; priority comes from the evidence kind.
 */
export function resolveBrief(out: BriefOutput, ev: Evidence): ResolvedBrief {
  const byId = new Map(ev.items.map((i) => [i.id, i]));
  const recommendations: ResolvedRecommendation[] = [];
  for (const r of out.recommendations) {
    const evidence = [...new Set(r.evidenceIds)].map((id) => byId.get(id)).filter((x): x is EvidenceItem => Boolean(x));
    if (!evidence.length) continue;
    const priority = PRIORITY[evidence[0].kind];
    if (wordingIsUnsafe(`${r.title} ${r.action} ${r.why}`, evidence)) {
      const fb = sampleBrief({ ...ev, items: [evidence[0]] }).recommendations[0];
      recommendations.push({ title: fb.title, action: fb.action, why: fb.why, priority, evidence });
    } else recommendations.push({ title: r.title, action: r.action, why: r.why, priority, evidence });
  }
  const headlineBad = wordingIsUnsafe(out.headline, []);
  return { headline: headlineBad ? sampleBrief(ev).headline : out.headline, recommendations };
}

export const AGENT_SYSTEM = [
  "You are a creative strategist for an Indian online brand. You write a short weekly direction on what kinds of ad creatives to make next.",
  "You get EVIDENCE: a JSON list of facts already measured from the brand's own ads (each has an id, a creative dimension and value, and how it performed against the average).",
  "Rules: use ONLY the evidence. Every recommendation must cite 1 to 4 evidence ids exactly as given. Never invent an id, a number, a percentage or a result. Do not write numbers at all; they are shown next to your text.",
  "WINNER means do more of it, LOSER means do less, TEST_MORE means promising but too little data, so test before committing.",
  "Write in plain, friendly English for a non-technical founder. Each action is one concrete thing to make or change. Write at most 5 recommendations, highest priority first.",
  "Reply as {\"headline\":\"...\",\"recommendations\":[{\"title\":\"...\",\"action\":\"...\",\"why\":\"...\",\"priority\":\"high|medium|low\",\"evidenceIds\":[\"...\"]}]}.",
].join(" ");

export function evidencePrompt(ev: Evidence): string {
  return JSON.stringify({
    evidence: ev.items.map((i) => ({
      id: i.id, kind: i.kind, dimension: safeValue(i.dimensionLabel), value: safeValue(i.value),
      roasVsAverage: Math.round((i.roas / i.baselineRoas) * 100) / 100, ads: i.adsCount, shareOfSpendPercent: Math.round(i.spendShare * 100), confidence: i.confidence.label,
    })),
  });
}
