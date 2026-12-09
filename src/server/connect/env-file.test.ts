import test from "node:test";
import assert from "node:assert/strict";
import { isSafeValue, maskLast4, parseEnv, updateEnv } from "./env-file";

test("parseEnv reads keys, quotes, ignores comments", () => {
  const e = parseEnv('# c\nA=1\nB="two words"\nC=\'x\'\r\nexport D=4\n');
  assert.deepEqual(e, { A: "1", B: "two words", C: "x", D: "4" });
});

test("updateEnv replaces in place and preserves comments and quoting", () => {
  const src = '# top\nA=1\n# mid\nB="old"\nC=3\n';
  const out = updateEnv(src, { B: "new", D: "4" });
  assert.equal(out, '# top\nA=1\n# mid\nB="new"\nC=3\nD=4\n');
});

test("updateEnv preserves CRLF", () => {
  const out = updateEnv("A=1\r\nB=2\r\n", { A: "9", Z: "z" });
  assert.equal(out, "A=9\r\nB=2\r\nZ=z\r\n");
  assert.ok(!/[^\r]\n/.test(out));
});

test("updateEnv does not touch commented keys", () => {
  assert.equal(updateEnv("# A=1\n", { A: "2" }), "# A=1\nA=2\n");
});

test("isSafeValue rejects newlines and quotes", () => {
  assert.equal(isSafeValue("abc123"), true);
  assert.equal(isSafeValue("a\nb"), false);
  assert.equal(isSafeValue('a"b'), false);
  assert.equal(isSafeValue(""), false);
});

test("maskLast4", () => {
  assert.equal(maskLast4("abcdefgh"), "••••efgh");
  assert.equal(maskLast4("ab"), "••••");
});
