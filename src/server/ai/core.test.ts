import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { runStructured, type AiDeps } from "./core";
import { checkCap, estimateCostInr, monthStartIst } from "../../lib/ai/cost";

const schema = z.object({ title: z.string(), score: z.number() });
const usage = { inputTokens: 100, outputTokens: 50 };

function deps(over: Partial<AiDeps> & { replies?: string[] } = {}) {
  const rows: unknown[] = [];
  let calls = 0;
  const replies = over.replies ?? ['{"title":"a","score":1}'];
  const d: AiDeps = {
    transport: async () => ({ text: replies[Math.min(calls++, replies.length - 1)], usage }),
    model: "claude-sonnet-5-5",
    getCapInr: async () => 500,
    getSpentInr: async () => 0,
    record: async (r) => void rows.push(r),
    ...over,
  };
  return { d, rows, calls: () => calls };
}
const inp = { orgId: "o", feature: "t", system: "s", user: "u", schema, sampleFactory: () => ({ title: "sample", score: 0 }) };

test("no key returns labelled sample and no network", async () => {
  const { d, rows } = deps({ transport: null });
  const r = await runStructured(d, inp);
  assert.ok(r.ok && r.isSample && r.data.title === "sample");
  assert.equal(rows.length, 1);
});

test("valid JSON incl. fenced is accepted, usage recorded", async () => {
  const { d, rows } = deps({ replies: ['```json\n{"title":"x","score":2}\n```'] });
  const r = await runStructured(d, inp);
  assert.ok(r.ok && !r.isSample && r.data.score === 2 && r.costInr > 0);
  assert.equal(rows.length, 1);
});

test("invalid then valid triggers exactly one repair", async () => {
  const { d, calls } = deps({ replies: ['{"title":1}', '{"title":"ok","score":3}'] });
  const r = await runStructured(d, inp);
  assert.ok(r.ok && r.data.title === "ok");
  assert.equal(calls(), 2);
});

test("invalid twice fails with sample, no third call", async () => {
  const { d, calls, rows } = deps({ replies: ["nope"] });
  const r = await runStructured(d, inp);
  assert.ok(!r.ok && r.error === "INVALID_OUTPUT");
  assert.equal(calls(), 2);
  assert.equal(rows.length, 1);
});

test("cap enforced before calling", async () => {
  const { d, calls } = deps({ getSpentInr: async () => 500 });
  const r = await runStructured(d, inp);
  assert.ok(!r.ok && r.error === "CAP_REACHED");
  assert.equal(calls(), 0);
});

test("transport error returns FAILED without leaking prompt", async () => {
  const { d } = deps({
    transport: async () => {
      throw new Error("secret prompt text");
    },
  });
  const r = await runStructured(d, inp);
  assert.ok(!r.ok && r.error === "FAILED" && !r.message.includes("secret"));
});

test("cost helpers", () => {
  assert.equal(checkCap(100, 500, 10).allowed, true);
  assert.equal(checkCap(495, 500, 10).allowed, false);
  assert.equal(checkCap(0, 0, 0).allowed, false);
  assert.ok(estimateCostInr("claude-sonnet-5-5", { inputTokens: 1e6, outputTokens: 0 }) > 0);
  const m = monthStartIst(new Date("2026-12-06T10:00:00Z"));
  assert.equal(m.toISOString(), "2026-11-30T18:30:00.000Z");
});
