/** Pure wording helpers. The model may only rephrase; every number it writes must come from the evidence. */
import { formatNumberIndian } from "@/lib/format";
import type { Card } from "./types";

/**
 * The database is not guaranteed to be UTF-8 (a Windows dev database rejected the rupee sign), so stored text uses "Rs "
 * and plain characters. The UI turns "Rs 4,500" back into the rupee sign for display.
 */
const inr = (n: number) => `Rs ${formatNumberIndian(Math.round(n))}`;
const x = (n: number) => `${Math.round(n * 100) / 100}x`;

/** Makes text safe to store anywhere: rupee sign to "Rs ", then drop characters outside basic Latin and Latin-1. */
export function dbSafe(s: string): string {
  return s.replace(/₹\s?/g, "Rs ").replace(/[^\x20-\x7E -ÿ]/g, "").replace(/\s+/g, " ").trim();
}

/** Plain-English title and explanation built only from the card's own numbers. */
export function templateText(c: Card): { title: string; explanation: string } {
  const f = (label: string) => c.evidence.facts.find((e) => e.label === label)?.value;
  const days = c.evidence.window.days;
  const name = c.entity.name;
  const saved = c.savings > 0 ? ` Estimated waste in this window: ${inr(c.savings)}.` : "";
  switch (c.kind) {
    case "PAUSE":
      return { title: `Pause "${name}"`, explanation: `It spent ${inr(f("Spent") ?? 0)} over ${days} days and got no sales.${saved}` };
    case "BUDGET_SHIFT": {
      if (c.change.action !== "SET_BUDGET") break;
      if (c.change.direction === "DOWN") {
        return {
          title: `Lower the daily budget of "${name}" to ${inr(c.change.to)}`,
          explanation: `Its return was ${x(f("Return on ad spend") ?? 0)} against your target of ${x(f("Your target") ?? 0)}, and it was below target on ${f("Days below target") ?? 0} of ${days} days.${saved}`,
        };
      }
      return {
        title: `Raise the daily budget of "${name}" to ${inr(c.change.to)}`,
        explanation: `It returned ${x(f("Return on ad spend") ?? 0)} against your target of ${x(f("Your target") ?? 0)} and used its whole budget on ${f("Days it used its whole budget") ?? 0} of ${days} days. It may be missing sales.`,
      };
    }
    case "PRODUCT_EXCLUDE": {
      const stock = f("Units in stock") ?? 0;
      return {
        title: `Stop advertising "${name}"`,
        explanation: stock <= 0
          ? `It is out of stock but still got ${inr(f("Spent on this product") ?? 0)} of ad spend over ${days} days.${saved}`
          : `It got ${inr(f("Spent on this product") ?? 0)} of ad spend over ${days} days with ${f("Sales") ?? 0} sales.${saved}`,
      };
    }
    case "CREATIVE_SWAP":
      return { title: `Refresh the ads in "${name}"`, explanation: `People saw your ads ${x(f("Times each person saw your ads") ?? 0)} on average and clicks are falling. A fresh image or video usually helps.${saved}` };
    case "FREQUENCY":
      return { title: `"${name}" shows ads too often`, explanation: `People saw your ads ${x(f("Times each person saw your ads") ?? 0)} on average (comfort limit ${x(f("Comfort limit") ?? 0)}). Widen the audience or add new creatives.${saved}` };
  }
  return { title: `Review "${name}"`, explanation: "Please take a look." };
}

/** Every number a model is allowed to write for this card. */
export function allowedNumbers(c: Card): number[] {
  const out: number[] = [c.savings, c.evidence.window.days];
  for (const f of c.evidence.facts) out.push(f.value);
  if (c.change.action === "SET_BUDGET") out.push(c.change.from, c.change.to);
  out.push(...numbersIn(c.entity.name), ...numbersIn(c.evidence.window.from), ...numbersIn(c.evidence.window.to));
  for (const r of c.evidence.rows) out.push(...numbersIn(r.label));
  // Sums and counts the sentence may legitimately state.
  out.push(c.evidence.rows.length, c.evidence.rows.reduce((a, r) => a + r.spend, 0));
  return out;
}

/** Every number in a piece of text, Indian or western grouping ("1,23,456.50" -> 123456.5). */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Number words and unit suffixes the digit check cannot see ("half", "five", "2 lakh", "3k", "40 percent"). */
const NUMBER_WORDS = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|lakhs?|crores?|million|billion|half|double|doubled|triple|tripled|twice|percent|per cent)\b|\d\s?(k|l|cr|lakh|crore|%)\b/i;

/** Verbs that contradict the card's action. A PAUSE card must never read like a budget raise, and so on. */
export function contradictsAction(text: string, c: Card): boolean {
  const up = /\b(raise|increase|scale|boost|grow|expand|add more|spend more)\b/i;
  const down = /\b(lower|reduce|cut|decrease|trim)\b/i;
  const pause = /\b(pause|stop|switch off|turn off|exclude|remove)\b/i;
  if (c.kind === "PAUSE" || c.kind === "PRODUCT_EXCLUDE") return up.test(text) || down.test(text);
  if (c.kind === "BUDGET_SHIFT" && c.change.action === "SET_BUDGET") {
    if (c.change.direction === "DOWN") return up.test(text) || pause.test(text);
    return down.test(text) || pause.test(text);
  }
  return up.test(text) && pause.test(text);
}

const close = (n: number, a: number) => Math.abs(n - a) <= (Math.abs(a) >= 10 ? 0.51 : 0.051);

/** True when every number in `text` appears (to rounding) among the allowed numbers. */
export function numbersAllowed(text: string, allowed: number[]): boolean {
  return numbersIn(text).every((n) => allowed.some((a) => close(n, a)));
}

/** The campaign or product name is the founder's own text; its words are not wording by the model. */
function stripName(text: string, c: Card): string {
  const n = c.entity.name.trim();
  return n ? text.split(n).join(" ") : text;
}

export interface Phrased { key: string; title: string; explanation: string }

/** Applies model wording to cards, keeping the deterministic text for any card whose wording invents a number or is empty/too long. */
export function applyPhrasing(cards: Card[], phrased: Phrased[] | null): { cards: Card[]; aiUsed: number; rejected: number } {
  const byKey = new Map((phrased ?? []).map((p) => [p.key, p]));
  let aiUsed = 0;
  let rejected = 0;
  const out = cards.map((c) => {
    const base = templateText(c);
    const p = byKey.get(c.key);
    if (!p) return { ...c, ...base, phrasedBy: "TEMPLATE" as const };
    const title = dbSafe(p.title);
    const explanation = dbSafe(p.explanation);
    const allowed = allowedNumbers(c);
    const named = title.toLowerCase().includes(c.entity.name.toLowerCase().slice(0, 40));
    const ok = named && !NUMBER_WORDS.test(stripName(`${title} ${explanation}`, c)) && !contradictsAction(stripName(`${title} ${explanation}`, c), c) && title.length > 0 && title.length <= 140 && explanation.length > 0 && explanation.length <= 400 && numbersAllowed(`${title} ${explanation}`, allowed);
    if (!ok) { rejected++; return { ...c, ...base, phrasedBy: "TEMPLATE" as const }; }
    aiUsed++;
    return { ...c, title, explanation, phrasedBy: "AI" as const };
  });
  return { cards: out, aiUsed, rejected };
}
