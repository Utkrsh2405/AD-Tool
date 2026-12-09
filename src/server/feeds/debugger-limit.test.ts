import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("debugger reserves a slot synchronously before any await", () => {
  const src = readFileSync("src/server/feeds/debugger.ts", "utf8");
  const i = src.indexOf("const release = reserve(");
  assert.ok(i > 0);
  assert.ok(!src.slice(src.indexOf("export async function debugUrl"), i).includes("await db"));
  assert.match(src, /MAX_IN_FLIGHT/);
});
