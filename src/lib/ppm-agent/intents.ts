/** PPM Agent chat: deterministic intent routing and answers built only from computed rows. Pure, no db. */
import { numbersIn } from "./evidence";

export type IntentId = "TOP" | "BOTTOM" | "WASTED" | "STOPLOSS" | "SUMMARY" | "UNKNOWN";
export interface ChatProduct { id: string; name: string; spend: number; revenue: number; orders: number; roas: number | null }
export interface StoplossFacts { rulesOn: number; rulesTotal: number; excluded: number; pendingApproval: number; capPct: number }
export interface ChatData { products: ChatProduct[]; stoploss: StoplossFacts | null; from: string; to: string }
export interface ChatLink { href: string; label: string }
export interface Answer { intent: IntentId; text: string; rows: ChatProduct[]; links: ChatLink[]; evidence: number[] }

export const SUGGESTIONS = [
  "Which products have the best ROAS?",
  "Which products have the worst ROAS?",
  "How much have I wasted?",
  "What is my stop-loss status?",
  "Give me a quick summary",
];

const has = (q: string, re: RegExp) => re.test(q);

/** Keyword routing. No model involved. Order matters: more specific intents first. */
export function routeIntent(raw: string): IntentId {
  const q = raw.toLowerCase().trim();
  if (!q) return "UNKNOWN";
  if (has(q, /stop.?loss|stoploss|auto.?exclu|exclusion/)) return "STOPLOSS";
  if (has(q, /wast|burn|no (sales|orders)|zero (sales|orders)|losing money|drain/)) return "WASTED";
  if (has(q, /worst|bottom|lowest|poor|weak|underperform|least/)) return "BOTTOM";
  if (has(q, /best|top|highest|winner|hero|most profitable|performing/)) return "TOP";
  if (has(q, /summary|overview|how am i doing|how are my|snapshot|overall/)) return "SUMMARY";
  if (has(q, /roas/)) return "TOP";
  return "UNKNOWN";
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);
const MIN_SPEND = 500;

export function topByRoas(ps: ChatProduct[], n = 5) {
  return ps.filter((p) => p.spend >= MIN_SPEND && p.roas !== null).sort((a, b) => (b.roas ?? 0) - (a.roas ?? 0) || b.spend - a.spend).slice(0, n);
}
export function bottomByRoas(ps: ChatProduct[], n = 5) {
  return ps.filter((p) => p.spend >= MIN_SPEND && p.roas !== null).sort((a, b) => (a.roas ?? 0) - (b.roas ?? 0) || b.spend - a.spend).slice(0, n);
}
export function wasted(ps: ChatProduct[]) {
  const list = ps.filter((p) => p.spend > 0 && p.orders === 0 && !(p.revenue > 0)).sort((a, b) => b.spend - a.spend);
  return { total: r0(list.reduce((s, p) => s + p.spend, 0)), list };
}

const L = {
  products: { href: "/product-intelligence", label: "Open Product Intelligence" },
  stoploss: { href: "/product-intelligence/stoploss", label: "Open Stop Loss" },
  bleed: { href: "/campaign-manager/bleed-agent", label: "Open Bleed Agent" },
};

const line = (p: ChatProduct) => `${p.name}: ${p.roas === null ? "no return yet" : `${r1(p.roas)}x return`} on ${r0(p.spend)} rupees spent, ${p.orders} orders`;

/** Builds the answer from data. `evidence` lists every number the text is allowed to contain. */
export function buildAnswer(intent: IntentId, d: ChatData): Answer {
  const ev = (rows: ChatProduct[], extra: number[] = []) => [...rows.flatMap((p) => [p.spend, p.revenue, p.orders, p.roas ?? NaN, r0(p.spend), r1(p.roas ?? 0)]), ...extra].filter((n) => Number.isFinite(n));
  if (intent === "UNKNOWN") return { intent, rows: [], links: [], evidence: [], text: "I can answer a few things about your product numbers: best and worst ROAS, wasted spend, and stop-loss status. Try one of the suggested questions." };
  if (intent === "STOPLOSS") {
    const s = d.stoploss;
    if (!s) return { intent, rows: [], links: [L.stoploss], evidence: [], text: "I could not read your stop-loss setup right now." };
    const text = s.rulesTotal === 0
      ? "You have no product stop-loss rules yet. Stop Loss can remove products that spend but do not sell."
      : `${s.rulesOn} of ${s.rulesTotal} stop-loss rules are on. ${s.excluded} products are excluded right now, ${s.pendingApproval} waiting for your approval. The safety cap is ${s.capPct}% of advertised products.`;
    return { intent, rows: [], links: [L.stoploss], text, evidence: [s.rulesOn, s.rulesTotal, s.excluded, s.pendingApproval, s.capPct] };
  }
  if (!d.products.length) return { intent, rows: [], links: [L.products], evidence: [], text: "There is no product ad spend in this period yet. Connect your ads and store, or pick a longer date range." };
  const period = `${d.from} to ${d.to}`;
  if (intent === "TOP" || intent === "BOTTOM") {
    const rows = intent === "TOP" ? topByRoas(d.products) : bottomByRoas(d.products);
    if (!rows.length) return { intent, rows, links: [L.products], evidence: [MIN_SPEND], text: `No product has spent ${MIN_SPEND} rupees or more in ${period}, so there is not enough data to rank.` };
    const head = intent === "TOP" ? "Your strongest products by return on ad spend" : "Your weakest products by return on ad spend";
    return { intent, rows, links: intent === "TOP" ? [L.products] : [L.products, L.stoploss], evidence: ev(rows, [MIN_SPEND]), text: `${head} (${period}, products with at least ${MIN_SPEND} rupees spent):\n${rows.map((p, i) => `${i + 1}. ${line(p)}`).join("\n")}` };
  }
  if (intent === "WASTED") {
    const w = wasted(d.products);
    if (!w.list.length) return { intent, rows: [], links: [L.products], evidence: [], text: `No product spent money without a sale in ${period}.` };
    const rows = w.list.slice(0, 5);
    return { intent, rows, links: [L.stoploss, L.bleed], evidence: ev(rows, [w.total, w.list.length]), text: `${r0(w.total)} rupees went to ${w.list.length} products with no orders in ${period}. Biggest:\n${rows.map((p, i) => `${i + 1}. ${p.name}: ${r0(p.spend)} rupees spent, 0 orders`).join("\n")}` };
  }
  const spend = d.products.reduce((s, p) => s + p.spend, 0), rev = d.products.reduce((s, p) => s + p.revenue, 0);
  const w = wasted(d.products);
  const roas = spend > 0 ? r1(rev / spend) : 0;
  return { intent, rows: [], links: [L.products, L.stoploss], evidence: [r0(spend), r0(rev), roas, r0(w.total), d.products.length], text: `${period}: ${d.products.length} products advertised, ${r0(spend)} rupees spent, ${r0(rev)} rupees earned back (${roas}x). ${r0(w.total)} rupees went to products with no orders.` };
}

/** True when every number in the reworded text appears in the evidence (small rounding allowed). Dates and list markers are ignored. */
export function phrasingMatches(text: string, evidence: number[], period?: { from: string; to: string }): boolean {
  let t = text;
  if (period) t = t.split(period.from).join(" ").split(period.to).join(" ");
  t = t.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ").replace(/^\s*\d+[.)]\s/gm, " ");
  return numbersIn(t).every((n) => evidence.some((e) => Math.abs(n - e) <= Math.max(0.06, Math.abs(e) * 0.005)));
}
