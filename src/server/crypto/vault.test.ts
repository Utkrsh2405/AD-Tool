import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { decrypt, encrypt } from "./vault";

test("derives a key from AUTH_SECRET, and keeps old values readable once a real key is added", () => {
  delete process.env.ENCRYPTION_KEY_V1;
  process.env.AUTH_SECRET = "first-secret-first-secret";
  const old = encrypt("hello");
  assert.equal(decrypt(old), "hello");

  process.env.ENCRYPTION_KEY_V1 = randomBytes(32).toString("base64");
  assert.equal(decrypt(old), "hello");
  assert.equal(decrypt(encrypt("new")), "new");

  process.env.AUTH_SECRET = "other-secret-other-secret";
  assert.throws(() => decrypt(old));
});

test("fails with no key and no AUTH_SECRET", () => {
  delete process.env.ENCRYPTION_KEY_V1;
  delete process.env.AUTH_SECRET;
  assert.throws(() => encrypt("x"), /ENCRYPTION_KEY_V1 is not set/);
});
