import test from "node:test";
import assert from "node:assert/strict";
import { autoGroupIdeas, findNegativeConflicts, normaliseEmail, normalisePhoneE164, parseKeywordBulk, rsaStrength } from "./pure";
import { hashCustomerRows } from "./hash";

test("bulk parse understands [exact] and \"phrase\"", () => {
  const r = parseKeywordBulk('running shoes\n"trail shoes"\n[buy shoes]\nrunning shoes', "BROAD");
  assert.deepEqual(r.keywords.map((k) => k.matchType), ["BROAD", "PHRASE", "EXACT"]);
  assert.equal(r.skipped, 1);
});
test("negative conflicts", () => {
  const c = findNegativeConflicts([{ text: "free shipping shoes", matchType: "PHRASE" }, { text: "red shoes", matchType: "EXACT" }], [{ text: "free", matchType: "BROAD" }]);
  assert.equal(c.length, 1);
});
test("india phone and email normalising", () => {
  assert.equal(normalisePhoneE164("098450 12345"), "+919845012345");
  assert.equal(normalisePhoneE164("12345"), null);
  assert.equal(normaliseEmail("A.B+x@gmail.com"), "ab+x@gmail.com");
  assert.equal(normaliseEmail("X@GoogleMail.com"), "x@googlemail.com");
  assert.equal(normaliseEmail("a.b+t@yahoo.com"), "a.b+t@yahoo.com");
});
test("hashing is sha256 hex, dedupes, counts invalid", () => {
  const r = hashCustomerRows([{ email: "a@b.com" }, { email: "A@B.com" }, { phone: "xx" }]);
  assert.equal(r.hashed.length, 1);
  assert.match(r.hashed[0]!.hashedEmail!, /^[0-9a-f]{64}$/);
  assert.equal(r.invalid, 1);
  assert.equal(r.duplicates, 1);
});
test("ad strength and grouping", () => {
  const s = rsaStrength({ headlines: ["a", "b", "c"], descriptions: ["x", "y"] }, []);
  assert.ok(s.tips.length > 0);
  const g = autoGroupIdeas([{ text: "red shoes", competition: "LOW" }, { text: "blue shoes", competition: "LOW" }, { text: "kurta", competition: "LOW" }]);
  assert.equal(g[0]!.theme, "shoes");
});
