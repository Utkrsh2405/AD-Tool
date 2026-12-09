import { test } from "node:test";
import assert from "node:assert/strict";
import { reasonMatchesEvidence, sampleItems, verifyItems, type EvidenceRow } from "./evidence";

const rows: EvidenceRow[] = [
  { id: "a", name: "Kurta", spend: 12000, revenue: 48000, orders: 40, roas: 4 },
  { id: "b", name: "Saree", spend: 3000, revenue: 600, orders: 1, roas: 0.2 },
];

test("reason numbers must match the product's own figures", () => {
  assert.ok(reasonMatchesEvidence("ROAS 4.0 on 12,000 spend", rows[0]));
  assert.ok(!reasonMatchesEvidence("ROAS 9 on 12000 spend", rows[0]));
  assert.ok(reasonMatchesEvidence("No numbers here", rows[0]));
});

test("verifyItems drops unknown products, duplicates and wrong numbers, and uses row figures", () => {
  const r = verifyItems(rows, [
    { id: "a", action: "PUSH", reason: "Earns 4 rupees back per rupee spent" },
    { id: "a", action: "PUSH", reason: "again" },
    { id: "b", action: "PAUSE", reason: "ROAS 3 is great" },
    { id: "zzz", action: "PUSH", reason: "ghost" },
  ]);
  assert.equal(r.items.length, 1);
  assert.equal(r.dropped, 3);
  assert.equal(r.items[0].spend, 12000);
});

test("sample items always verify against their rows", () => {
  const s = sampleItems(rows);
  assert.ok(s.length >= 2);
  assert.equal(verifyItems(rows, s).dropped, 0);
});
