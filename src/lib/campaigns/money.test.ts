import { test } from "node:test";
import assert from "node:assert/strict";
import { toMetaMinor, toMicros, fromMetaMinor, fromMicros } from "./money";

test("toMetaMinor converts rupees to paise", () => {
  assert.equal(toMetaMinor(1), 100);
  assert.equal(toMetaMinor(500), 50000);
  assert.equal(toMetaMinor(1234.56), 123456);
  assert.equal(toMetaMinor(0), 0);
});

test("toMetaMinor rounds to whole paise", () => {
  assert.equal(toMetaMinor(0.005), 1);
  assert.equal(toMetaMinor(10.004), 1000);
  assert.ok(Number.isInteger(toMetaMinor(99.99)));
});

test("toMicros converts rupees to micros", () => {
  assert.equal(toMicros(1), 1_000_000);
  assert.equal(toMicros(500), 500_000_000);
  assert.equal(toMicros(0.5), 500_000);
  assert.equal(toMicros(1234.567891), 1_234_567_891);
});

test("conversions reject invalid input", () => {
  for (const bad of [NaN, Infinity, -1, -0.01]) {
    assert.throws(() => toMetaMinor(bad));
    assert.throws(() => toMicros(bad));
  }
  assert.throws(() => toMetaMinor("5" as unknown as number));
});

test("round trip", () => {
  assert.equal(fromMetaMinor(toMetaMinor(750.25)), 750.25);
  assert.equal(fromMicros(toMicros(750.25)), 750.25);
  assert.equal(fromMetaMinor("12345"), 123.45);
});
