import { test } from "node:test";
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { hashPassword, verifyPassword, checkPasswordStrength, needsRehash } from "./password";

test("hash then verify; unique salts; wrong password fails", async () => {
  const h = await hashPassword("correct horse battery");
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.ok(!h.includes("correct horse"));
  assert.equal(await verifyPassword("correct horse battery", h), true);
  assert.equal(await verifyPassword("correct horse batterY", h), false);
  assert.notEqual(h, await hashPassword("correct horse battery"));
  assert.equal(needsRehash(h), false);
});

test("known vector verifies (independent scryptSync)", async () => {
  const salt = Buffer.from("0123456789abcdef");
  const key = scryptSync("pässword-Vector-1", salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const stored = `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
  assert.equal(await verifyPassword("pässword-Vector-1", stored), true);
  assert.equal(await verifyPassword("password-Vector-1", stored), false);
});

test("malformed or missing hashes never verify", async () => {
  assert.equal(await verifyPassword("x", null), false);
  assert.equal(await verifyPassword("x", "garbage"), false);
  assert.equal(await verifyPassword("x", "scrypt$1$1$1$AA$AA"), false);
});

test("strength rules", () => {
  assert.equal(checkPasswordStrength("short").ok, false);
  assert.equal(checkPasswordStrength("password123").ok, false);
  assert.equal(checkPasswordStrength("aaaaaaaaaaaa").ok, false);
  assert.equal(checkPasswordStrength("riya12345678", { email: "riya@brand.in" }).ok, false);
  assert.equal(checkPasswordStrength("blue tiger eats mango").score, 4);
  assert.equal(checkPasswordStrength("tenchars123").ok, true);
});

test("8 characters is the minimum", () => {
  assert.equal(checkPasswordStrength("mk7#qLp").ok, false);
  assert.equal(checkPasswordStrength("mk7#qLp2").ok, true);
  assert.equal(checkPasswordStrength("12345678").ok, false);
  assert.equal(checkPasswordStrength("password").ok, false);
});
