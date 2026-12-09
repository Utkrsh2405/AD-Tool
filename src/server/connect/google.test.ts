import test from "node:test";
import assert from "node:assert/strict";
import { validateClientId, validateClientSecret, normalizeCustomerId, friendlyGoogleError, sanitizeDetail } from "./google-helpers";

const id = "1234567890-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com";
test("client id", () => {
  assert.equal(validateClientId(id), null);
  assert.ok(validateClientId("abc"));
  assert.ok(validateClientId(""));
});
test("client secret", () => {
  assert.equal(validateClientSecret("GOCSPX-abcdefghijk123"), null);
  assert.ok(validateClientSecret(id));
  assert.ok(validateClientSecret("a b"));
});
test("customer id", () => {
  assert.deepEqual(normalizeCustomerId("123-456-7890"), { ok: true, value: "1234567890" });
  assert.deepEqual(normalizeCustomerId(""), { ok: true, value: "" });
  assert.equal(normalizeCustomerId("12345").ok, false);
});
test("errors", () => {
  assert.equal(friendlyGoogleError("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION").code, "needs_explorer");
  assert.equal(friendlyGoogleError(new Error("invalid_grant")).code, "reconnect");
  assert.equal(friendlyGoogleError("???").code, "unknown");
});
test("sanitize", () => {
  assert.ok(!sanitizeDetail("Bearer ya29.abc123 GOCSPX-xyz").includes("abc123"));
});
