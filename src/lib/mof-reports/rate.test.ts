import test from "node:test";
import assert from "node:assert/strict";
import { funnelRate } from "./rate";

test("funnelRate is bounded and null when untracked", () => {
  assert.equal(funnelRate(9, 5), null);
  assert.equal(funnelRate(3, 0), null);
  assert.equal(funnelRate(0, 0), null);
  assert.equal(funnelRate(1, 4), 0.25);
  assert.equal(funnelRate(5, 5), 1);
});
