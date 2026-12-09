import test from "node:test";
import assert from "node:assert/strict";
import { friendlyMetaError } from "./format-error";

test("terms error is friendly", () => {
  assert.match(friendlyMetaError(new Error("(#200) code 1870090 terms")), /Custom Audience terms/);
});
test("tokens are scrubbed", () => {
  const m = friendlyMetaError(new Error("boom access_token=EAAB1234567890123456789012345 more"));
  assert.ok(!m.includes("EAAB1234"));
});
test("stub errors", () => {
  assert.match(friendlyMetaError(new Error("not implemented: x")), /still being set up/);
});
