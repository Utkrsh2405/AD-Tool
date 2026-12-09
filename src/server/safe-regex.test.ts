import test from "node:test";
import assert from "node:assert/strict";
import { buildSafeRegex } from "./safe-regex";
test("rejects polynomial ReDoS shapes", () => {
  for (const p of [".*.*.*.*x", "(.*)(.*)(.*)(.*)x", "\\d*\\d*\\d*\\d*!", "(a?){30}a{30}", "(a+)+"]) assert.equal(buildSafeRegex(p).ok, false, p);
});
test("accepts normal patterns", () => {
  for (const p of ["ugc|testimonial", "^summer.*sale$", "/offer\d+/i"]) assert.equal(buildSafeRegex(p).ok, true, p);
});
