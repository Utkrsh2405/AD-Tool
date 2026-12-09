import test from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, normalizePhone, parseHub, SOON_TILE_IDS } from "./catalog";

test("phone normalisation", () => {
  assert.equal(normalizePhone("98765 43210"), "+919876543210");
  assert.equal(normalizePhone("+971 50 123 4567"), "+971501234567");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("abc"), null);
});
test("only shopify/meta/google are real", () => {
  const real = CATEGORIES.flatMap((c) => c.tiles).filter((t) => t.real).map((t) => t.id).sort();
  assert.deepEqual(real, ["google", "meta", "shopify"]);
  assert.ok(SOON_TILE_IDS.includes("snapchat") && !SOON_TILE_IDS.includes("whatsapp"));
});
test("parseHub tolerates junk", () => {
  assert.equal(parseHub({ whatsapp: 5 }).whatsapp.numbers.length, 0);
  assert.equal(parseHub(undefined).reportCurrency.currency, "INR");
});
