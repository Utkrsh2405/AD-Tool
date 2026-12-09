import test from "node:test";
import assert from "node:assert/strict";
import { stateFromPincode } from "@/lib/india/pincode";
import { generateOrders, generateProducts, mulberry32 } from "./generators";
import { buildAdStructure, utmPool } from "./generators-ads";
import { generateInsights } from "./generators-insights";
import { CITIES } from "./geo";

const TODAY = "2026-12-05";
const build = () => {
  const products = generateProducts(mulberry32(1));
  const specs = buildAdStructure();
  const { orders, customers } = generateOrders(mulberry32(7), products, TODAY, utmPool(specs));
  return { products, specs, orders, customers };
};

test("generation is deterministic", () => {
  const a = build();
  const b = build();
  assert.equal(a.orders.length, b.orders.length);
  assert.equal(a.orders[100].grossSales, b.orders[100].grossSales);
  assert.deepEqual(a.products[5].variants, b.products[5].variants);
});

test("catalog has about 120 products with 3-6 variants in the price range", () => {
  const { products } = build();
  assert.equal(products.length, 120);
  for (const p of products) {
    assert.ok(p.variants.length >= 3 && p.variants.length <= 6);
    for (const v of p.variants) assert.ok(v.price >= 499 && v.price <= 7099);
  }
  assert.ok(products.some((p) => p.inStockVariantPct === 0));
  assert.ok(products.some((p) => p.tags.includes("Bestseller")));
});

test("90 days of orders with a realistic daily volume", () => {
  const { orders } = build();
  const perDay = new Map<string, number>();
  for (const o of orders) perDay.set(o.day, (perDay.get(o.day) ?? 0) + 1);
  assert.equal(perDay.size, 90);
  const full = [...perDay.entries()].filter(([d]) => d !== TODAY).map(([, n]) => n);
  assert.ok(Math.min(...full) >= 30, `min ${Math.min(...full)}`);
  assert.ok(Math.max(...full) <= 150);
  assert.ok(orders.some((o) => o.discountCodes.includes("FESTIVE20")));
  assert.ok(orders.some((o) => o.note?.includes("internal")) && orders.some((o) => o.isTest));
});

test("COD share and RTO rates are in realistic bounds", () => {
  const { orders } = build();
  const settled = orders.filter((o) => !o.cancelled && o.ageDays >= 10);
  const cod = settled.filter((o) => o.paymentMode === "COD");
  const pre = settled.filter((o) => o.paymentMode === "PREPAID");
  const share = cod.length / settled.length;
  assert.ok(share > 0.48 && share < 0.62, `cod share ${share}`);
  const rate = (xs: typeof settled) => xs.filter((o) => o.rtoStatus !== "NONE").length / xs.length;
  assert.ok(rate(cod) > 0.16 && rate(cod) < 0.28, `cod rto ${rate(cod)}`);
  assert.ok(rate(pre) > 0.02 && rate(pre) < 0.07, `prepaid rto ${rate(pre)}`);
});

test("pincodes agree with the app's state lookup", () => {
  const { orders } = build();
  for (const c of CITIES) assert.equal(stateFromPincode(`${c.prefix}001`), c.state, c.city);
  for (const o of orders.slice(0, 500)) assert.equal(stateFromPincode(o.pincode), o.state);
});

test("order money adds up", () => {
  const { orders } = build();
  for (const o of orders.slice(0, 300)) {
    assert.ok(Math.abs(o.netSales - (o.grossSales - o.discounts - o.refunds)) < 0.02);
    assert.ok(o.lines.length >= 1);
  }
});

test("insights: levels add up, bad ad sets exist, fatigue is visible", () => {
  const { products, specs } = build();
  const rows = generateInsights(mulberry32(11), specs, TODAY, products);
  assert.ok(rows.length > 5000);
  const sum = (level: string) => rows.filter((r) => r.level === level && r.productExtId === null).reduce((s, r) => s + r.spend, 0);
  assert.ok(Math.abs(sum("CAMPAIGN") - sum("ADSET")) < 5);
  assert.ok(Math.abs(sum("ADSET") - sum("AD")) < 5);
  const roas = (id: string) => {
    const r = rows.filter((x) => x.level === "ADSET" && x.entityExtId === id);
    return r.reduce((s, x) => s + x.purchaseValue, 0) / r.reduce((s, x) => s + x.spend, 0);
  };
  const bad = specs.flatMap((c) => c.adSets).filter((s) => s.roas > 0 && s.roas < 0.6);
  assert.ok(bad.length >= 2);
  for (const s of bad) assert.ok(roas(s.extId) < 1.8, s.name);
  const fat = specs.flatMap((c) => c.adSets.flatMap((s) => s.ads)).find((a) => a.fatigue);
  assert.ok(fat);
  const ad = rows.filter((r) => r.level === "AD" && r.entityExtId === fat.extId);
  const early = ad.slice(-35, -28);
  const late = ad.slice(-7);
  const avg = (xs: typeof ad, f: (r: (typeof ad)[number]) => number) => xs.reduce((s, r) => s + f(r), 0) / xs.length;
  assert.ok(avg(late, (r) => r.frequency ?? 0) > avg(early, (r) => r.frequency ?? 0) * 1.4);
  assert.ok(avg(late, (r) => r.clicks / r.impressions) < avg(early, (r) => r.clicks / r.impressions) * 0.9);
});
