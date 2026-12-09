import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE_STARTING_CREDITS, MAX_RUN_PRODUCTS, buildSpec, csvCell, debit, discountPct, estimateRun, manifestCsv, newLedger, planProducts, textFor, validateCustomText, type OverlaySpec, type ProductFacts } from "./core";

const p = (o: Partial<ProductFacts> = {}): ProductFacts => ({ id: "p1", title: "Kurta", imageUrl: "https://x/a.jpg", minPrice: 750, compareAtMax: 1000, totalInventory: 5, ...o });

test("discount and text per template", () => {
  assert.equal(discountPct(p()), 25);
  assert.equal(discountPct(p({ compareAtMax: null })), null);
  assert.equal(textFor({ template: "PRICE_DROP" }, p()), "25% OFF");
  assert.equal(textFor({ template: "SALE_BADGE" }, p({ compareAtMax: 700 })), null);
  assert.equal(textFor({ template: "LOW_STOCK" }, p()), "Only 5 left");
  assert.equal(textFor({ template: "LOW_STOCK" }, p({ totalInventory: 0 })), null);
  assert.equal(textFor({ template: "LOW_STOCK" }, p({ totalInventory: 50 })), null);
});

test("custom text validation", () => {
  assert.equal(validateCustomText("   ").ok, false);
  assert.equal(validateCustomText("x".repeat(25)).ok, false);
  assert.deepEqual(validateCustomText(" Diwali\nsale "), { ok: true, text: "Diwali sale" });
  assert.ok("error" in buildSpec("CUSTOM", { customText: "" }));
});

test("estimate never exceeds balance", () => {
  const e = estimateRun(150, 100);
  assert.equal(e.affordable, false);
  assert.equal(e.included, 100);
  assert.equal(estimateRun(40, 100).credits, 40);
  assert.equal(estimateRun(40, 100).affordable, true);
  assert.equal(estimateRun(0, 100).affordable, false);
  assert.equal(estimateRun(1000, 5000).included, MAX_RUN_PRODUCTS);
  assert.equal(estimateRun(10, -5).included, 0);
});

test("ledger debit is guarded and idempotent", () => {
  const l = newLedger("2026-12-08T00:00:00Z");
  assert.equal(l.balance, FREE_STARTING_CREDITS);
  assert.equal(debit(l, 101, "x", "r1", "t"), null);
  assert.equal(debit(l, 0, "x", "r1", "t"), null);
  const d = debit(l, 30, "run", "r1", "t")!;
  assert.equal(d.balance, 70);
  assert.equal(debit(d, 30, "run", "r1", "t")!.balance, 70);
  assert.equal(debit(d, 71, "run", "r2", "t"), null);
});

test("manifest csv escapes and blocks formulas", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell(-5), "-5");
  const spec = buildSpec("PRICE_DROP", {}) as OverlaySpec;
  const plan = planProducts(spec, [p(), p({ id: "p2", imageUrl: null }), p({ id: "p3", compareAtMax: null })]);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.skippedNoImage, 1);
  assert.equal(plan.skippedNotEligible, 1);
  assert.match(manifestCsv(plan.rows), /^product_id,product_title,image_url/);
});
