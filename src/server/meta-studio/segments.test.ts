import test from "node:test";
import assert from "node:assert/strict";
import { buildSegmentWhere, countUsable, guessColumnMap, normalisePhoneIN } from "./segments";
import { simReach, simSearch, simLookalikeReady } from "./sim";
import { buildTargeting, EMPTY_FORM } from "./targeting-spec";

test("india phone normalisation", () => {
  assert.equal(normalisePhoneIN("98765 43210"), "919876543210");
  assert.equal(normalisePhoneIN("+91-98765-43210"), "919876543210");
  assert.equal(normalisePhoneIN("12345"), null);
});
test("usable rows", () => {
  const r = countUsable([{ EMAIL: "a@b.com" }, { PHONE: "9876543210" }, { EMAIL: "bad" }, {}]);
  assert.deepEqual(r, { total: 4, usable: 2 });
});
test("segment where is org scoped", () => {
  const s = JSON.stringify(buildSegmentWhere("org1", { repeatBuyers: true, payment: "COD", lastOrderDays: 30 }));
  assert.ok(s.includes("org1") && s.includes("ordersCount") && s.includes("COD"));
});
test("column guess", () => {
  const m = guessColumnMap(["Email", "Mobile Number", "First Name", "Pincode"]);
  assert.equal(m.EMAIL, "Email"); assert.equal(m.PHONE, "Mobile Number"); assert.equal(m.ZIP, "Pincode");
});
test("sim reach narrows with interests and tier", () => {
  const wide = simReach(buildTargeting(EMPTY_FORM));
  const narrow = simReach(buildTargeting({ ...EMPTY_FORM, regions: [{ key: "1", name: "x" }], interests: [{ id: "1", name: "a" }, { id: "2", name: "b" }] }));
  assert.ok(narrow.usersUpper < wide.usersUpper);
});
test("sim search and lookalike timing", () => {
  assert.ok(simSearch("interest", "yoga").length >= 1);
  assert.equal(simLookalikeReady(new Date(Date.now() - 1000)), false);
  assert.equal(simLookalikeReady(new Date(Date.now() - 200_000)), true);
});
