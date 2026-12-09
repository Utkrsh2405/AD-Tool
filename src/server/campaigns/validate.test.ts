import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateWorstCase, worstCaseAmount } from "./validate";
import { validSpec } from "../../lib/campaigns/fixtures";

const NOW = "2026-11-01T00:00:00Z";

test("open-ended daily budgets: total null, perDay includes overdelivery", () => {
  const w = estimateWorstCase(validSpec(), NOW);
  assert.equal(w.total, null);
  assert.equal(w.days, null);
  assert.equal(w.nominalPerDay, 1800);
  assert.equal(w.perDay, 1000 * 1.25 + 800 * 2);
  assert.equal(worstCaseAmount(validSpec(), NOW), w.perDay);
  assert.match(w.note, /No end date/);
});

test("meta only, daily with end", () => {
  const s = validSpec();
  delete s.google;
  s.meta!.startTime = "2026-11-01T00:00:00Z";
  s.meta!.endTime = "2026-11-11T00:00:00Z";
  const w = estimateWorstCase(s, NOW);
  assert.equal(w.days, 10);
  assert.equal(w.total, 12500);
  assert.equal(w.nominalPerDay, 1000);
});

test("meta lifetime total is exactly the lifetime budget", () => {
  const s = validSpec();
  delete s.google;
  s.meta!.budget = { type: "LIFETIME", amount: 30000, level: "CBO" };
  s.meta!.startTime = "2026-11-01T00:00:00Z";
  s.meta!.endTime = "2026-11-11T00:00:00Z";
  const w = estimateWorstCase(s, NOW);
  assert.equal(w.total, 30000);
  assert.equal(w.nominalPerDay, 3000);
});

test("google only with dates (IST inclusive)", () => {
  const s = validSpec();
  delete s.meta;
  s.google!.startDate = "2026-11-01";
  s.google!.endDate = "2026-11-05";
  const w = estimateWorstCase(s, NOW);
  assert.equal(w.days, 5);
  assert.equal(w.total, 800 * 10);
});

test("one open-ended platform makes total null", () => {
  const s = validSpec();
  s.meta!.startTime = "2026-11-01T00:00:00Z";
  s.meta!.endTime = "2026-11-03T00:00:00Z";
  assert.equal(estimateWorstCase(s, NOW).total, null);
});

test("both dated: totals add", () => {
  const s = validSpec();
  s.meta!.startTime = "2026-11-01T00:00:00Z";
  s.meta!.endTime = "2026-11-03T00:00:00Z";
  s.google!.startDate = "2026-11-01";
  s.google!.endDate = "2026-11-02";
  const w = estimateWorstCase(s, NOW);
  assert.equal(w.total, 1000 * 1.25 * 2 + 800 * 4);
});

test("long google run is capped by the monthly limit", () => {
  const s = validSpec();
  delete s.meta;
  s.google!.startDate = "2026-11-01";
  s.google!.endDate = "2027-01-29";
  const w = estimateWorstCase(s, NOW);
  assert.ok(w.total !== null && w.days !== null);
  assert.ok(w.total! < 800 * w.days! * 2);
  assert.ok(w.total! <= 800 * Math.ceil(w.days! / 30.4) * 30.4 + 1);
});
