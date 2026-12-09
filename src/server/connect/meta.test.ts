import test from "node:test";
import assert from "node:assert/strict";
import { diffPermissions, mapMetaError, sanitize, isUsableStatus, looksLikeMetaToken, redirectUriFor, META_APP_SECRET_RE } from "./meta-helpers";

test("diffPermissions", () => {
  assert.deepEqual(diffPermissions([]), { missing: [], blocking: false, explanations: [] });
  const d = diffPermissions(["ads_read"]);
  assert.equal(d.blocking, false);
  assert.deepEqual(d.missing, ["ads_management", "business_management", "catalog_management"]);
  assert.equal(diffPermissions(["public_profile"]).blocking, true);
  assert.equal(diffPermissions(["ads_read", "ads_management", "business_management", "catalog_management"]).missing.length, 0);
});

test("mapMetaError", () => {
  assert.match(mapMetaError(190, 400).message, /invalid or expired/);
  assert.match(mapMetaError(4, 400).message, /slow down/);
  assert.match(mapMetaError(undefined, 503).message, /problem right now/);
  assert.match(mapMetaError(999, 400).message, /fresh one/);
});

test("sanitize hides tokens", () => {
  assert.ok(!sanitize("bad access_token=EAABsbCS1234567890xyz&x=1").includes("EAAB"));
  assert.ok(!sanitize("Bearer abc.def").includes("abc.def"));
  assert.ok(!sanitize(mapMetaError(190, 400, "token EAABsbCS1234567890xyz bad").technical).includes("EAABsbCS"));
});

test("misc", () => {
  assert.equal(isUsableStatus(1), true);
  assert.equal(isUsableStatus(2), false);
  assert.equal(looksLikeMetaToken("short"), false);
  assert.equal(looksLikeMetaToken("EAA" + "x".repeat(60)), true);
  assert.equal(redirectUriFor("http://localhost:3000/"), "http://localhost:3000/api/connect/meta/callback");
  assert.equal(META_APP_SECRET_RE.test("0123456789abcdef0123456789abcdef"), true);
});
