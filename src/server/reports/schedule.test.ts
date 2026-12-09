import test from "node:test";
import assert from "node:assert/strict";
import { cadenceOf, cronMatches, istParts, latestFire, parseCron, periodFor } from "./cron";

// 2026-03-02 is a Monday. 09:00 IST == 03:30 UTC.
const mon9 = new Date("2026-03-02T03:30:00.000Z");

test("parse rejects bad cron", () => {
  for (const e of ["", "* * * *", "60 * * * *", "* 24 * * *", "* * 0 * *", "a b c d e", "*/0 * * * *", "5-2 * * * *"]) assert.equal(parseCron(e), null, e);
});
test("IST conversion crosses the date line", () => {
  const p = istParts(new Date("2026-03-01T20:00:00.000Z"));
  assert.equal(p.day, "2026-03-02");
  assert.equal(p.hour, 1);
  assert.equal(p.minute, 30);
});
test("daily 9am matches only at 09:00 IST", () => {
  const p = parseCron("0 9 * * *");
  assert.ok(p && cronMatches(p, istParts(mon9)));
  assert.ok(p && !cronMatches(p, istParts(new Date("2026-03-02T09:00:00.000Z"))));
});
test("weekly Monday and Sunday as 0 or 7", () => {
  assert.ok(cronMatches(parseCron("0 9 * * 1")!, istParts(mon9)));
  assert.ok(!cronMatches(parseCron("0 9 * * 2")!, istParts(mon9)));
  const sun = istParts(new Date("2026-03-01T03:30:00.000Z"));
  assert.ok(cronMatches(parseCron("0 9 * * 0")!, sun));
  assert.ok(cronMatches(parseCron("0 9 * * 7")!, sun));
});
test("monthly on the 1st", () => {
  assert.ok(cronMatches(parseCron("0 9 1 * *")!, istParts(new Date("2026-04-01T03:30:00.000Z"))));
  assert.ok(!cronMatches(parseCron("0 9 1 * *")!, istParts(mon9)));
});
test("steps, lists and ranges", () => {
  const p = parseCron("*/15 9-10 * * 1-5")!;
  assert.ok(cronMatches(p, istParts(new Date("2026-03-02T03:45:00.000Z"))));
  assert.ok(!cronMatches(p, istParts(new Date("2026-03-02T03:40:00.000Z"))));
  assert.ok(parseCron("0,30 * * * *")!.sets[0].has(30));
});
test("dom and dow both set use OR", () => {
  const p = parseCron("0 9 15 * 1")!;
  assert.ok(cronMatches(p, istParts(mon9))); // Monday, not the 15th
});
test("latestFire finds a fire inside the 15 minute window", () => {
  const f = latestFire("0 9 * * *", new Date("2026-03-02T03:44:30.000Z"));
  assert.equal(f?.toISOString(), "2026-03-02T03:30:00.000Z");
});
test("latestFire is null outside the window", () => {
  assert.equal(latestFire("0 9 * * *", new Date("2026-03-02T03:46:00.000Z")), null);
  assert.equal(latestFire("bad", mon9), null);
});
test("cadence detection", () => {
  assert.equal(cadenceOf("0 9 * * *"), "daily");
  assert.equal(cadenceOf("0 9 * * 1"), "weekly");
  assert.equal(cadenceOf("0 9 1 * *"), "monthly");
});
test("period: daily is yesterday in IST", () => {
  assert.deepEqual(periodFor("daily", mon9), { from: "2026-03-01", to: "2026-03-01" });
});
test("period: weekly is the 7 complete days before today", () => {
  assert.deepEqual(periodFor("weekly", mon9), { from: "2026-02-23", to: "2026-03-01" });
});
test("period: monthly is the previous calendar month, incl. leap and year change", () => {
  assert.deepEqual(periodFor("monthly", new Date("2026-03-01T03:30:00.000Z")), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(periodFor("monthly", new Date("2028-03-01T03:30:00.000Z")), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(periodFor("monthly", new Date("2026-01-01T03:30:00.000Z")), { from: "2025-12-01", to: "2025-12-31" });
});
test("period uses IST date, not UTC date", () => {
  // 00:10 IST on 1 Mar is still 28 Feb in UTC.
  assert.deepEqual(periodFor("daily", new Date("2026-02-28T18:40:00.000Z")), { from: "2026-02-28", to: "2026-02-28" });
});
