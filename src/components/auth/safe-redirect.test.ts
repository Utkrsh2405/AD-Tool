import { test } from "node:test";
import assert from "node:assert/strict";
import { safeCallbackPath } from "./safe-redirect";

test("keeps same-site paths", () => {
  assert.equal(safeCallbackPath("/campaigns?x=1"), "/campaigns?x=1");
  assert.equal(safeCallbackPath("https://app.example.com/reports", "https://app.example.com"), "/reports");
});
test("blocks open redirects", () => {
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com/x", "javascript:alert(1)", "evil.com", "/%0d", "/a\nb", "data:text/html,x"])
    assert.equal(safeCallbackPath(bad, "https://app.example.com"), "/overview", bad);
  assert.equal(safeCallbackPath("https://evil.com", undefined), "/overview");
});
test("never loops back to login", () => {
  assert.equal(safeCallbackPath("/login?callbackUrl=/x"), "/overview");
});
