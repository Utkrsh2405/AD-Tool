import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUploadRequests, hashCustomerList, normalizeIndiaPhone, normalizeValue, sha256 } from "./hash";

test("known sha256 vectors from Meta docs", () => {
  assert.equal(sha256("mary@example.com"), "f1904cf1a9d73a55fa5de0ac823c4403ded71afd4c3248d00bdcd0866552bb79");
  assert.equal(sha256("15559876543"), "1ef970831d7963307784fa8688e8fce101a15685d62aa765fed23f3a2c576a4e");
});
test("email trim/lowercase then hash", () => {
  const b = hashCustomerList([{ EMAIL: "  Mary@Example.com " }]);
  assert.deepEqual(b.schema, ["EMAIL"]);
  assert.equal(b.data[0][0], "f1904cf1a9d73a55fa5de0ac823c4403ded71afd4c3248d00bdcd0866552bb79");
});
test("india phones", () => {
  for (const p of ["98765 43210", "09876543210", "+91 98765-43210", "919876543210", "(98765) 43210"]) assert.equal(normalizeIndiaPhone(p), "919876543210");
  assert.equal(normalizeIndiaPhone("12345"), null);
  assert.equal(normalizeIndiaPhone("5876543210"), null);
  assert.equal(normalizeIndiaPhone("abc"), null);
  assert.equal(normalizeIndiaPhone("+1 555 987 6543"), "15559876543");
  assert.equal(hashCustomerList([{ PHONE: "+91 98765 43210" }]).data[0][0], sha256("919876543210"));
});
test("field rules", () => {
  assert.equal(normalizeValue("FN", " Anjali-Rao! "), "anjalirao");
  assert.equal(normalizeValue("CT", "New  Delhi"), "newdelhi");
  assert.equal(normalizeValue("ST", "Tamil Nadu"), "tamilnadu");
  assert.equal(normalizeValue("ZIP", "560 001"), "560001");
  assert.equal(normalizeValue("COUNTRY", "India"), "in");
  assert.equal(normalizeValue("COUNTRY", "IN"), "in");
  assert.equal(normalizeValue("GEN", "Female"), "f");
  assert.equal(normalizeValue("GEN", "x"), null);
  assert.equal(normalizeValue("DOBM", "3"), "03");
  assert.equal(normalizeValue("DOBM", "13"), null);
  assert.equal(normalizeValue("EMAIL", "not-an-email"), null);
});
test("multi-key row uses GEN schema key, extern id unhashed", () => {
  const b = hashCustomerList([{ EMAIL: "a@b.in", GEN: "m", EXTERN_ID: "C-1" }]);
  assert.deepEqual(b.schema, ["EMAIL", "GEN", "EXTERN_ID"]);
  assert.equal(b.data[0][1], sha256("m"));
  assert.equal(b.data[0][2], "C-1");
});
test("invalid rows and duplicates are accounted", () => {
  const b = hashCustomerList([
    { EMAIL: "a@b.in" }, { EMAIL: " A@B.in " }, { FN: "x" }, { PHONE: "123" }, { EMAIL: "bad", PHONE: "9876543210" },
  ]);
  assert.equal(b.rowsTotal, 5);
  assert.equal(b.rowsInvalid, 2);
  assert.equal(b.rowsDuplicate, 1);
  assert.equal(b.data.length, 2);
  assert.ok(b.invalidReasons.some((r) => /no valid phone number or email/.test(r.reason) && r.count === 2));
  assert.equal(b.rowsTotal, b.data.length + b.rowsInvalid + b.rowsDuplicate);
  assert.deepEqual(b.schema, ["EMAIL", "PHONE"]);
  assert.equal(b.data[1][0], ""); // bad email blanked
});
test("batching 10,000 with session object", () => {
  const rows = Array.from({ length: 25_001 }, (_, i) => ({ EMAIL: `u${i}@x.in` }));
  const reqs = buildUploadRequests(hashCustomerList(rows), 123);
  assert.equal(reqs.length, 3);
  assert.deepEqual(reqs.map((r) => r.payload.data.length), [10000, 10000, 5001]);
  assert.deepEqual(reqs.map((r) => r.session.batch_seq), [1, 2, 3]);
  assert.deepEqual(reqs.map((r) => r.session.last_batch_flag), [false, false, true]);
  assert.equal(reqs[0].session.estimated_num_total, 25001);
  assert.equal(buildUploadRequests(hashCustomerList(rows), 1, 99999)[0].payload.data.length, 10000);
});
