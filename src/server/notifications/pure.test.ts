import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNotification } from "./pure";

test("normalizes and trims", () => {
  const n = normalizeNotification({ orgId: "o", type: "ALERT", entityType: "CAMPAIGN", title: "  Hi  ", dedupeKey: "  " });
  assert.equal(n.title, "Hi");
  assert.equal(n.dedupeKey, null);
  assert.equal(n.userId, null);
  assert.equal(n.body, "");
});

test("limits title length and rejects empty", () => {
  assert.equal(normalizeNotification({ orgId: "o", type: "WARNING", entityType: "AD", title: "x".repeat(300) }).title.length, 140);
  assert.throws(() => normalizeNotification({ orgId: "o", type: "WARNING", entityType: "AD", title: "   " }));
});
