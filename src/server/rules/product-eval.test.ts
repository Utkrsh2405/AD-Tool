import test from "node:test";
import assert from "node:assert/strict";
import type { Condition } from "@/lib/rules/catalogues";
import type { GDay } from "./catalogue-eval";
import { estimateSavedSpend, evaluateCatalogueConditions, parseCatalogueConditions } from "./catalogue-eval";
import {
  ExclusionCapError, assertWithinCap, capAllowance, parseProductSettings, planExclusions, planReinclusions,
  DEFAULT_PRODUCT_SETTINGS, type ProductInput,
} from "./product-eval";

const TODAY = "2026-12-07";
const day = (offset: number, o: Partial<GDay>): GDay => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - offset);
  return { date: d.toISOString().slice(0, 10), spend: 0, impressions: 0, clicks: 0, purchases: 0, purchaseValue: 0, ...o };
};
/** A product that spent `spendPerDay` for 7 days with the given purchases / revenue per day. */
const prod = (id: string, spendPerDay: number, purchases = 0, revenuePerDay = 0, stock = 10): ProductInput => ({
  id, title: `Product ${id}`, stock,
  days: Array.from({ length: 7 }, (_, i) => day(i + 1, { spend: spendPerDay, purchases, purchaseValue: revenuePerDay })),
});

const noSales: Condition[] = [
  { metric: "spend", op: "gt", value: 1000, windowDays: 7 },
  { metric: "orders", op: "eq", value: 0, windowDays: 7 },
];
const base = (over: Partial<Parameters<typeof planExclusions>[0]> = {}): Parameters<typeof planExclusions>[0] => ({
  products: [], conditions: noSales, settings: { ...DEFAULT_PRODUCT_SETTINGS }, today: TODAY, exempt: new Set(), alreadyExcluded: new Set(),
  inCooldown: new Set(), catalogSize: 100, capPct: 20, ...over,
});

test("conditions: spend > Y with zero purchases", () => {
  const r = evaluateCatalogueConditions("PRODUCT", noSales, prod("a", 300).days, { stock: 5 }, TODAY);
  assert.equal(r.pass, true);
  assert.equal(evaluateCatalogueConditions("PRODUCT", noSales, prod("b", 300, 1, 900).days, { stock: 5 }, TODAY).pass, false);
  assert.equal(evaluateCatalogueConditions("PRODUCT", noSales, prod("c", 100).days, { stock: 5 }, TODAY).pass, false); // spent 700 only
});

test("conditions: ROAS < X over last N days; ROAS is undefined with no spend (never matches)", () => {
  const c: Condition[] = [{ metric: "roas", op: "lt", value: 1, windowDays: 3 }];
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, prod("a", 100, 1, 50).days, {}, TODAY).pass, true);
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, prod("a", 100, 1, 150).days, {}, TODAY).pass, false);
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, [], {}, TODAY).pass, false);
});

test("conditions: linked stock = 0 and stock unknown", () => {
  const c: Condition[] = [{ metric: "stock", op: "eq", value: 0 }];
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, [], { stock: 0 }, TODAY).pass, true);
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, [], { stock: 3 }, TODAY).pass, false);
  assert.equal(evaluateCatalogueConditions("PRODUCT", c, [], {}, TODAY).pass, false);
});

test("empty condition list never matches", () => {
  assert.equal(evaluateCatalogueConditions("PRODUCT", [], prod("a", 500).days, { stock: 0 }, TODAY).pass, false);
});

test("parseCatalogueConditions drops unknown metrics and bad values", () => {
  const out = parseCatalogueConditions("PRODUCT", [
    { metric: "roas", op: "lt", value: 1, windowDays: 7 }, { metric: "hookRate", op: "lt", value: 1 }, { metric: "stock", op: "eq", value: 0, windowDays: 9 }, { metric: "spend", op: "bad", value: 1 },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[1]!.windowDays, undefined); // stock is point-in-time
});

test("exclusion cap: allowance maths", () => {
  assert.equal(capAllowance({ catalogSize: 100, currentlyExcluded: 0, capPct: 20 }), 20);
  assert.equal(capAllowance({ catalogSize: 100, currentlyExcluded: 15, capPct: 20 }), 5);
  assert.equal(capAllowance({ catalogSize: 100, currentlyExcluded: 30, capPct: 20 }), 0);
  assert.equal(capAllowance({ catalogSize: 7, currentlyExcluded: 0, capPct: 20 }), 1); // floor(1.4)
  assert.equal(capAllowance({ catalogSize: 3, currentlyExcluded: 0, capPct: 20 }), 0); // tiny catalogue: nothing is auto-excluded
});

test("exclusion cap: plan never exceeds the cap and drops the least wasteful first", () => {
  const products = Array.from({ length: 30 }, (_, i) => prod(`p${String(i).padStart(2, "0")}`, 200 + i * 10)); // all match; higher index = more spend
  const plan = planExclusions(base({ products, catalogSize: 100, capPct: 20 }));
  assert.equal(plan.toExclude.length, 20);
  assert.equal(plan.capHit, true);
  assert.ok(plan.toExclude.some((x) => x.productId === "p29")); // biggest waste kept in the list
  assert.ok(!plan.toExclude.some((x) => x.productId === "p00"));
  assert.equal(plan.blocked.filter((b) => b.reason === "cap").length, 10);
});

test("exclusion cap: already-excluded products and pending approvals use up the allowance", () => {
  const products = Array.from({ length: 10 }, (_, i) => prod(`n${i}`, 300));
  const already = new Set(Array.from({ length: 15 }, (_, i) => `old${i}`));
  const plan = planExclusions(base({ products, catalogSize: 100, capPct: 20, alreadyExcluded: already, reserved: 2 }));
  assert.equal(plan.toExclude.length, 3); // 20 - 15 - 2
  const full = planExclusions(base({ products, catalogSize: 100, capPct: 20, alreadyExcluded: new Set(Array.from({ length: 20 }, (_, i) => `o${i}`)) }));
  assert.equal(full.toExclude.length, 0);
});

test("assertWithinCap throws inside-transaction style when exceeded and passes at the limit", () => {
  assert.doesNotThrow(() => assertWithinCap({ catalogSize: 100, currentlyExcluded: 10, adding: 10, capPct: 20 }));
  assert.throws(() => assertWithinCap({ catalogSize: 100, currentlyExcluded: 10, adding: 11, capPct: 20 }), ExclusionCapError);
  assert.doesNotThrow(() => assertWithinCap({ catalogSize: 100, currentlyExcluded: 99, adding: 0, capPct: 20 })); // nothing to add
});

test("exemptions: an exempt product is never excluded", () => {
  const plan = planExclusions(base({ products: [prod("keep", 900), prod("lose", 900)], exempt: new Set(["keep"]) }));
  assert.deepEqual(plan.toExclude.map((x) => x.productId), ["lose"]);
  assert.deepEqual(plan.blocked.map((b) => [b.productId, b.reason]), [["keep", "exempt"]]);
});

test("exemptions beat the cap and every other path (exempt + out of stock still safe)", () => {
  const stockOut: Condition[] = [{ metric: "stock", op: "eq", value: 0 }];
  const plan = planExclusions(base({ products: [prod("vip", 0, 0, 0, 0)], conditions: stockOut, exempt: new Set(["vip"]), capPct: 100 }));
  assert.equal(plan.toExclude.length, 0);
});

test("do not exclude if revenue >= Y (protected), exclude when below", () => {
  const settings = { ...DEFAULT_PRODUCT_SETTINGS, protectRevenue: { value: 5000, windowDays: 7 } };
  // spends 300/day with no ad-attributed orders but website revenue... here revenue rides on purchaseValue: 800/day = 5600 over 7d
  const earner: ProductInput = { id: "earner", title: "Earner", stock: 5, days: Array.from({ length: 7 }, (_, i) => day(i + 1, { spend: 300, purchases: 0, purchaseValue: 800 })) };
  const plan = planExclusions(base({ products: [earner, prod("dud", 300)], settings }));
  assert.deepEqual(plan.toExclude.map((x) => x.productId), ["dud"]);
  assert.equal(plan.blocked.find((b) => b.productId === "earner")?.reason, "protected_revenue");
  // exactly at the threshold is protected (>=)
  const edge: ProductInput = { id: "edge", title: "Edge", stock: 5, days: Array.from({ length: 7 }, (_, i) => day(i + 1, { spend: 300, purchaseValue: 5000 / 7 })) };
  const p2 = planExclusions(base({ products: [edge], settings: { ...settings, protectRevenue: { value: 4999.99, windowDays: 7 } } }));
  assert.equal(p2.toExclude.length, 0);
});

test("cooldown: a product handled recently is not touched again", () => {
  const plan = planExclusions(base({ products: [prod("a", 300)], inCooldown: new Set(["a"]) }));
  assert.equal(plan.toExclude.length, 0);
  assert.equal(plan.blocked[0]?.reason, "cooldown");
});

test("minimum spend guard ignores tiny spenders", () => {
  const c: Condition[] = [{ metric: "orders", op: "eq", value: 0, windowDays: 7 }]; // zero orders alone would match everything
  const plan = planExclusions(base({ products: [prod("tiny", 10), prod("real", 400)], conditions: c, settings: { ...DEFAULT_PRODUCT_SETTINGS, minSpend: 1000 } }));
  assert.deepEqual(plan.toExclude.map((x) => x.productId), ["real"]);
});

test("already-excluded products are skipped silently", () => {
  const plan = planExclusions(base({ products: [prod("a", 300)], alreadyExcluded: new Set(["a"]) }));
  assert.equal(plan.toExclude.length, 0);
  assert.equal(plan.blocked.length, 0);
});

test("saved spend is an estimate: recent daily spend x 7 and zero without spend", () => {
  assert.equal(estimateSavedSpend(prod("a", 300).days, TODAY), 2100);
  assert.equal(estimateSavedSpend([], TODAY), 0);
  const plan = planExclusions(base({ products: [prod("a", 300), prod("b", 200)] }));
  assert.equal(plan.estSavedSpend, 3500);
});

test("auto re-include: only products whose conditions no longer hold, and not within cooldown", () => {
  const recovered = prod("rec", 300, 3, 2000); // now has orders
  const stillBad = prod("bad", 300);
  const fresh = prod("fresh", 300, 3, 2000);
  const out = planReinclusions({ candidates: [recovered, stillBad, fresh], conditions: noSales, today: TODAY, inCooldown: new Set(["fresh"]) });
  assert.deepEqual(out.map((x) => x.productId), ["rec"]);
});

test("settings parser is defensive", () => {
  const s = parseProductSettings({ protectRevenue: { value: -1, windowDays: 7 }, runEveryHours: 0, autoReinclude: "yes", minSpend: -5 });
  assert.equal(s.protectRevenue, undefined);
  assert.equal(s.runEveryHours, 24);
  assert.equal(s.autoReinclude, false);
  assert.equal(s.minSpend, 0);
  assert.deepEqual(parseProductSettings({ protectRevenue: { value: 100, windowDays: 30 }, autoReinclude: true, runEveryHours: 6 }).protectRevenue, { value: 100, windowDays: 30 });
});
