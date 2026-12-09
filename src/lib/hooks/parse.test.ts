import test from "node:test";
import assert from "node:assert/strict";
import { parseHook, validateRule, coverage, toRule } from "./parse";

const d = (delimiter: string, index: number) => ({ kind: "delimiter", delimiter, index }) as const;

test("delimiter picks the right part, trimmed", () => {
  assert.equal(parseHook(d("|", 2), { name: "Summer | Offer 20% | Reel" }), "Offer 20%");
  assert.equal(parseHook(d("_", 1), { name: "diwali_sale_v2" }), "diwali");
});
test("last part with -1", () => assert.equal(parseHook(d("_", -1), { name: "a_b_c" }), "c"));
test("index out of range is null", () => assert.equal(parseHook(d("|", 5), { name: "a|b" }), null));
test("name without delimiter is null", () => assert.equal(parseHook(d("|", 1), { name: "Plain name" }), null));
test("empty part and empty name are null", () => {
  assert.equal(parseHook(d("|", 2), { name: "a||c" }), null);
  assert.equal(parseHook(d("|", 1), { name: "" }), null);
});
test("unicode values", () => assert.equal(parseHook(d("|", 2), { name: "दिवाली | छूट 20% | 🎉" }), "छूट 20%"));
test("multi-char delimiter", () => assert.equal(parseHook(d(" - ", 2), { name: "Broad 18-45 - Creative A" }), "Creative A"));
test("regex named group", () => {
  const r = { kind: "regex", pattern: "hook-(?<h>[a-z]+)" } as const;
  assert.equal(parseHook(r, { name: "ad_hook-urgency_v1" }), "urgency");
  assert.equal(parseHook({ ...r, group: "h" }, { name: "x hook-Proof" }), "Proof");
  assert.equal(parseHook(r, { name: "nothing here" }), null);
});
test("regex numbered group and whole match", () => {
  assert.equal(parseHook({ kind: "regex", pattern: "v([0-9]+)" }, { name: "ad v12" }), "12");
  assert.equal(parseHook({ kind: "regex", pattern: "reel|static" }, { name: "My Reel ad" }), "Reel");
});
test("ReDoS patterns rejected", () => {
  assert.ok(validateRule({ kind: "regex", pattern: "(a+)+$" }));
  assert.ok(validateRule({ kind: "regex", pattern: "(a|a)*b" }));
  assert.equal(parseHook({ kind: "regex", pattern: "(a+)+$" }, { name: "aaaaaaaaaaaaaaaaaaaaaaaa!" }), null);
});
test("invalid regex and bad index rejected", () => {
  assert.ok(validateRule({ kind: "regex", pattern: "(" }));
  assert.ok(validateRule(d("|", 0)));
  assert.ok(validateRule(d("", 1)));
});
test("tags", () => {
  assert.equal(parseHook({ kind: "tag", key: "Theme" }, { name: "x", tags: ["theme:Festive", "a:b"] }), "Festive");
  assert.equal(parseHook({ kind: "tag", key: "theme" }, { name: "x" }), null);
});
test("coverage and toRule", () => {
  const c = coverage(d("|", 1), [{ name: "a|b" }, { name: "a|c" }, { name: "plain" }]);
  assert.deepEqual(c, { matched: 2, total: 3, distinct: 1 });
  assert.equal(toRule({ kind: "nope" }), null);
  assert.deepEqual(toRule({ kind: "tag", key: "k" }), { kind: "tag", key: "k" });
});
