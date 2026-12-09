import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFiltersAndSort, buildRows, groupingMayDoubleCount, type FactRow, type ProductDim } from "./product-insights";

const dim = (id: string, extra: Partial<ProductDim> = {}): ProductDim => ({ id, title: `P ${id}`, productType: "Kurta", vendor: "V", skus: [`sku-${id}`], collections: [], sets: [], ...extra });
const f = (productId: string, platform: "META" | "GOOGLE", spend: number, revenue: number, orders = 1, isEstimated = false): FactRow => ({ productId, platform, spend, revenue, orders, impressions: 1000, clicks: 50, isEstimated });

test("rows split by platform with totals, roas null on zero spend, ctr fraction", () => {
  const dims = new Map([["a", dim("a")], ["b", dim("b")]]);
  const rows = buildRows([f("a", "META", 100, 300), f("a", "GOOGLE", 50, 50), f("b", "META", 0, 0, 0)], dims, "product");
  const a = rows.find((r) => r.key === "a")!;
  assert.equal(a.total.spend, 150);
  assert.equal(a.total.roas, 350 / 150);
  assert.equal(a.meta.roas, 3);
  assert.equal(a.total.ctr, 100 / 2000);
  assert.equal(rows.find((r) => r.key === "b")!.total.roas, null);
});

test("estimated flag propagates", () => {
  const rows = buildRows([f("a", "META", 10, 0, 0, true), f("a", "GOOGLE", 10, 0, 0)], new Map([["a", dim("a")]]), "product");
  assert.equal(rows[0].meta.isEstimated, true);
  assert.equal(rows[0].google.isEstimated, false);
  assert.equal(rows[0].isEstimated, true);
});

test("category grouping and collection double counting", () => {
  const dims = new Map([
    ["a", dim("a", { collections: [{ id: "c1", title: "C1" }, { id: "c2", title: "C2" }] })],
    ["b", dim("b", { productType: null, collections: [{ id: "c1", title: "C1" }] })],
  ]);
  const facts = [f("a", "META", 100, 200), f("b", "META", 50, 50)];
  const cat = buildRows(facts, dims, "category");
  assert.deepEqual(cat.map((r) => r.name).sort(), ["Kurta", "Uncategorised"]);
  const col = buildRows(facts, dims, "collection");
  assert.equal(col.reduce((s, r) => s + r.total.spend, 0), 250); // a counted twice
  assert.equal(col.find((r) => r.key === "c1")!.productCount, 2);
  assert.equal(groupingMayDoubleCount("collection"), true);
  assert.equal(groupingMayDoubleCount("vendor"), false);
});

test("search, filter, sort (null roas last when descending)", () => {
  const dims = new Map([["a", dim("a")], ["b", dim("b")], ["c", dim("c")]]);
  const rows = buildRows([f("a", "META", 100, 400), f("b", "META", 200, 200), f("c", "META", 0, 0, 0)], dims, "product");
  assert.deepEqual(applyFiltersAndSort(rows, { sort: { key: "roas", dir: "desc" } }).map((r) => r.key), ["a", "b", "c"]);
  assert.deepEqual(applyFiltersAndSort(rows, { filters: [{ metric: "roas", op: "gte", value: 2 }] }).map((r) => r.key), ["a"]);
  assert.deepEqual(applyFiltersAndSort(rows, { search: "p b" }).map((r) => r.key), ["b"]);
  assert.deepEqual(applyFiltersAndSort(rows, { sort: { key: "spend", dir: "asc" } }).map((r) => r.key), ["c", "a", "b"]);
});
