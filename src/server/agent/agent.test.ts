import test from "node:test";
import assert from "node:assert/strict";
import { addDays, type DayMetrics } from "@/server/rules/conditions";
import { buildCards, MAX_PRODUCT_CARDS } from "./detectors";
import { detectZeroConversions } from "./detectors/zero-conversions";
import { detectLowRoas } from "./detectors/low-roas";
import { detectScaleUp } from "./detectors/scale-up";
import { detectProducts } from "./detectors/products";
import { detectFrequency } from "./detectors/frequency";
import { allowedNumbers, applyPhrasing, numbersAllowed, numbersIn, templateText } from "./phrase";
import { parsePrefs } from "./prefs";
import { DEFAULT_PREFS, type CampaignFacts, type DetectInput, type ProductFacts } from "./types";

const ASOF = "2026-12-05";
const day = (i: number, o: Partial<DayMetrics>): DayMetrics => ({ date: addDays(ASOF, -i), spend: 0, impressions: 10000, clicks: 200, purchases: 0, purchaseValue: 0, frequency: 1.5, ...o });
const mk = (name: string, budget: number | null, f: (i: number) => Partial<DayMetrics>, category?: string): CampaignFacts => ({
  platform: "META", externalId: name, name, dailyBudget: budget, category, days: [0, 1, 2, 3, 4, 5, 6].map((i) => day(i, f(i))),
});
const base = (campaigns: CampaignFacts[], products: ProductFacts[] = [], prefs = DEFAULT_PREFS): DetectInput => ({ asOf: ASOF, prefs, roasTarget: 2, maxDailyBudget: 100000, campaigns, products });
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

const zero = mk("Zero", 3000, () => ({ spend: 1000 }));
const low = mk("Low", 3000, () => ({ spend: 1000, purchases: 2, purchaseValue: 1200 }));
const strong = mk("Strong", 2000, () => ({ spend: 1950, purchases: 6, purchaseValue: 7800 }));
const fresh = mk("Fatigue", 5000, (i) => ({ spend: 1500, purchases: 3, purchaseValue: 3000, frequency: 5, clicks: i < 2 ? 100 : 250 }));
const fine = mk("Fine", 3000, () => ({ spend: 1000, purchases: 4, purchaseValue: 4000 }));
const branding = mk("Brand", 3000, () => ({ spend: 1000 }), "BRANDING");

test("zero conversions -> PAUSE, branding skipped, small spend skipped", () => {
  const cards = detectZeroConversions(base([zero, fine, branding, mk("Tiny", 500, () => ({ spend: 100 }))]));
  assert.deepEqual(cards.map((c) => c.entity.name), ["Zero"]);
  assert.equal(cards[0].kind, "PAUSE");
  assert.equal(cards[0].savings, 5000); // 5 days x 1000
});

test("low ROAS -> BUDGET_SHIFT down by the aggressiveness cut, only with a daily budget", () => {
  const cards = detectLowRoas(base([low, fine, mk("NoBudget", null, () => ({ spend: 1000, purchases: 2, purchaseValue: 1200 }))]));
  assert.equal(cards.length, 1);
  const ch = cards[0].change;
  assert.equal(ch.action, "SET_BUDGET");
  if (ch.action === "SET_BUDGET") { assert.equal(ch.direction, "DOWN"); assert.equal(ch.from, 3000); assert.equal(ch.to, 2100); }
  // each day: 1000 - 1200/2 = 400
  assert.equal(cards[0].savings, 2000);
});

test("careful is stricter than bold", () => {
  const mild = mk("Mild", 3000, () => ({ spend: 1000, purchases: 2, purchaseValue: 1800 })); // roas 1.8 vs target 2
  assert.equal(detectLowRoas(base([mild], [], { ...DEFAULT_PREFS, aggressiveness: "careful" })).length, 0);
  assert.equal(detectLowRoas(base([mild], [], { ...DEFAULT_PREFS, aggressiveness: "bold" })).length, 1);
});

test("scale up respects the 50% guard and the daily cap, saves nothing", () => {
  const cards = detectScaleUp(base([strong], [], { ...DEFAULT_PREFS, aggressiveness: "bold" }));
  assert.equal(cards.length, 1);
  const ch = cards[0].change;
  assert.ok(ch.action === "SET_BUDGET" && ch.direction === "UP");
  if (ch.action === "SET_BUDGET") assert.ok(ch.to <= ch.from * 1.5);
  assert.equal(cards[0].savings, 0);
  const capped = detectScaleUp({ ...base([strong]), maxDailyBudget: 2050 });
  assert.equal(capped.length, 0); // cap leaves < 5% headroom, so no suggestion
  const ok = detectScaleUp({ ...base([strong]), maxDailyBudget: 2300 });
  if (ok[0].change.action === "SET_BUDGET") assert.ok(ok[0].change.to <= 2300);
});

test("products: wasted and out-of-stock", () => {
  const days = [0, 1, 2, 3, 4].map((i) => ({ date: addDays(ASOF, -i), spend: 500, purchases: 0, revenue: 0 }));
  const cards = detectProducts(base([], [
    { productId: "p1", title: "Wasted Kurta", inventory: 10, days },
    { productId: "p2", title: "Sold Out Saree", inventory: 0, days: days.map((d) => ({ ...d, spend: 50 })) },
    { productId: "p3", title: "Healthy", inventory: 10, days: days.map((d) => ({ ...d, purchases: 1, revenue: 2000 })) },
  ]));
  assert.deepEqual(cards.map((c) => c.entity.name).sort(), ["Sold Out Saree", "Wasted Kurta"]);
  const oos = cards.find((c) => c.entity.externalId === "p2")!;
  assert.equal(oos.savings, 250);
  assert.match(oos.evidence.basis, /no stock/);
});

test("frequency: CREATIVE_SWAP when clicks fall, FREQUENCY otherwise", () => {
  const cards = detectFrequency(base([fresh, mk("Steady", 5000, () => ({ spend: 1500, purchases: 3, purchaseValue: 3000, frequency: 5 }))]));
  assert.equal(cards.find((c) => c.entity.name === "Fatigue")!.kind, "CREATIVE_SWAP");
  assert.equal(cards.find((c) => c.entity.name === "Steady")!.kind, "FREQUENCY");
});

test("every card: projected savings equals the sum of its evidence rows", () => {
  const prods: ProductFacts[] = Array.from({ length: 9 }, (_, k) => ({
    productId: `p${k}`, title: `Prod ${k}`, inventory: k % 2 ? 0 : 5, days: [0, 1, 2, 3, 4].map((i) => ({ date: addDays(ASOF, -i), spend: 333.33 + k, purchases: 0, revenue: 0 })),
  }));
  const cards = buildCards(base([zero, low, strong, fresh, fine], prods));
  assert.ok(cards.length > 3);
  for (const c of cards) {
    assert.equal(c.savings, sum(c.evidence.rows.map((r) => r.saving)), c.key);
    assert.ok(c.evidence.rows.length > 0);
  }
});

test("one card per item, products capped, biggest saving first", () => {
  const both = mk("Both", 3000, () => ({ spend: 1000, frequency: 5 })); // zero-sale AND high frequency
  const prods: ProductFacts[] = Array.from({ length: 9 }, (_, k) => ({ productId: `p${k}`, title: `P${k}`, inventory: 0, days: [{ date: ASOF, spend: 900, purchases: 0, revenue: 0 }] }));
  const cards = buildCards(base([both, low], prods));
  assert.equal(cards.filter((c) => c.entity.name === "Both").length, 1);
  assert.equal(cards.find((c) => c.entity.name === "Both")!.kind, "PAUSE");
  assert.ok(cards.filter((c) => c.kind === "PRODUCT_EXCLUDE").length <= MAX_PRODUCT_CARDS);
  for (let i = 1; i < cards.length; i++) assert.ok(cards[i - 1].savings >= cards[i].savings);
});

test("allow switches remove whole families of suggestions", () => {
  const prefs = { ...DEFAULT_PREFS, allow: { budgetShifts: false, pauses: false, creativeSwaps: false, productExclusions: false } };
  assert.equal(buildCards(base([zero, low, strong, fresh], [], prefs)).length, 0);
});

test("numbersIn handles Indian grouping and decimals", () => {
  assert.deepEqual(numbersIn("Rs 1,23,456.50 over 5 days at 2.4x"), [123456.5, 5, 2.4]);
});

test("phrasing: numbers must come from the evidence", () => {
  const [card] = buildCards(base([zero]));
  const allowed = allowedNumbers(card);
  assert.ok(numbersAllowed("It spent ₹5,000 over 5 days and got no sales.", allowed));
  assert.ok(!numbersAllowed("It will save you ₹9,999 next month.", allowed));
  assert.ok(!numbersAllowed("Cut 40% of the budget.", allowed));
  const bad = applyPhrasing([card], [{ key: card.key, title: "Pause it", explanation: "This will recover ₹77,000 for you." }]);
  assert.equal(bad.cards[0].phrasedBy, "TEMPLATE");
  assert.equal(bad.cards[0].explanation, templateText(card).explanation);
  assert.equal(bad.rejected, 1);
  const good = applyPhrasing([card], [{ key: card.key, title: `Pause ${card.entity.name}`, explanation: "It spent ₹5,000 in 5 days with no sales." }]);
  assert.equal(good.cards[0].phrasedBy, "AI");
  assert.equal(good.aiUsed, 1);
  const none = applyPhrasing([card], null);
  assert.equal(none.cards[0].phrasedBy, "TEMPLATE");
});

test("template text itself only uses evidence numbers", () => {
  const cards = buildCards(base([zero, low, strong, fresh], [{ productId: "p", title: "Old Kurta", inventory: 0, days: [{ date: ASOF, spend: 900, purchases: 0, revenue: 0 }] }], { ...DEFAULT_PREFS, aggressiveness: "bold" }));
  for (const c of cards) {
    const t = templateText(c);
    assert.ok(numbersAllowed(`${t.title} ${t.explanation}`, allowedNumbers(c)), `${c.key}: ${t.title} / ${t.explanation}`);
  }
});

test("prefs: partial or invalid stored data falls back to defaults", () => {
  assert.deepEqual(parsePrefs(undefined), DEFAULT_PREFS);
  assert.equal(parsePrefs({ aggressiveness: "bold" }).aggressiveness, "bold");
  assert.equal(parsePrefs({ aggressiveness: "reckless" }).aggressiveness, "balanced");
  assert.equal(parsePrefs({ allow: { pauses: false } }).allow.budgetShifts, true);
  assert.equal(parsePrefs({ windowDays: 99 }).windowDays, DEFAULT_PREFS.windowDays);
});

test("phrasing: rejects number words, contradicting verbs and titles without the entity name", () => {
  const [card] = buildCards(base([zero]));
  const name = card.entity.name;
  const t = (title: string, explanation: string) => applyPhrasing([card], [{ key: card.key, title, explanation }]).cards[0].phrasedBy;
  assert.equal(t(`Pause "${name}"`, "It wasted five thousand rupees."), "TEMPLATE");
  assert.equal(t(`Raise the budget of "${name}"`, "It is doing well."), "TEMPLATE");
  assert.equal(t("Pause this one", "It got no sales."), "TEMPLATE");
  assert.equal(t(`Pause "${name}"`, "It saves Rs 2 lakh."), "TEMPLATE");
  assert.equal(t(`Pause "${name}"`, "It got no sales."), "AI");
});
