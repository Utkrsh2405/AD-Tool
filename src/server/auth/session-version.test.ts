import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionVersionValid } from "./session-version";

test("session is revoked after a sessionVersion bump or when sv is missing", () => {
  assert.equal(sessionVersionValid(0, 0), true);
  assert.equal(sessionVersionValid(0, 1), false);
  assert.equal(sessionVersionValid(undefined, 0), false);
  assert.equal(sessionVersionValid(1, undefined), false);
});
