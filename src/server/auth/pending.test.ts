import { test } from "node:test";
import assert from "node:assert/strict";
import { signPendingToken, verifyPendingToken } from "./pending";

process.env.AUTH_SECRET = "test-secret-test-secret-123456";

test("pending token round trip, expiry and tamper", () => {
  const t = signPendingToken("u1", "A@b.in", 1000);
  assert.deepEqual(verifyPendingToken(t, 2000), { uid: "u1", email: "a@b.in" });
  assert.equal(verifyPendingToken(t, 1000 + 5 * 60_000 + 1), null);
  const [b, s] = t.split(".");
  assert.equal(verifyPendingToken(`${b}x.${s}`, 2000), null);
  assert.equal(verifyPendingToken(undefined), null);
});
