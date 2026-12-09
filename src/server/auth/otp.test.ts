import { test } from "node:test";
import assert from "node:assert/strict";
import { issueCode, verifyCode, OTP_TTL_MS, type OtpDeps, type CodeRow, type CodePurpose } from "./otp";

process.env.AUTH_SECRET = "test-secret-test-secret-123456";

function fake() {
  let t = new Date("2026-12-06T10:00:00Z").getTime();
  const rows: CodeRow[] = [];
  let id = 0;
  const deps: OtpDeps = {
    now: () => new Date(t),
    latest: async (e, p) => [...rows].filter((r) => r.email === e && r.purpose === p).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null,
    create: async (r) => { rows.push({ id: String(++id), attempts: 0, consumedAt: null, createdAt: new Date(t), ...r }); },
    invalidateAll: async (e, p, at) => { rows.filter((r) => r.email === e && r.purpose === p && !r.consumedAt).forEach((r) => (r.consumedAt = at)); },
    bumpAttempts: async (i) => ++rows.find((r) => r.id === i)!.attempts,
    consume: async (i, at) => { const r = rows.find((x) => x.id === i)!; if (r.consumedAt) return false; r.consumedAt = at; return true; },
  };
  return { deps, rows, advance: (ms: number) => { t += ms; } };
}
const P: CodePurpose = "LOGIN";

test("issues 6 digits, stores only a hash, verifies once", async () => {
  const f = fake();
  const r = await issueCode({ email: "A@b.in", purpose: P }, f.deps);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.match(r.code, /^\d{6}$/);
  assert.ok(!JSON.stringify(f.rows).includes(r.code));
  assert.deepEqual(await verifyCode({ email: "a@b.in", purpose: P, code: r.code }, f.deps), { ok: true });
  assert.deepEqual(await verifyCode({ email: "a@b.in", purpose: P, code: r.code }, f.deps), { ok: false, reason: "invalid" });
});

test("60s resend cooldown, then new code invalidates old", async () => {
  const f = fake();
  const a = await issueCode({ email: "a@b.in", purpose: P }, f.deps);
  const b = await issueCode({ email: "a@b.in", purpose: P }, f.deps);
  assert.equal(b.ok, false);
  f.advance(61_000);
  const c = await issueCode({ email: "a@b.in", purpose: P }, f.deps);
  assert.ok(a.ok && c.ok);
  if (a.ok && c.ok && a.code !== c.code) assert.equal((await verifyCode({ email: "a@b.in", purpose: P, code: a.code }, f.deps)).ok, false);
});

test("expires after 10 minutes", async () => {
  const f = fake();
  const a = await issueCode({ email: "a@b.in", purpose: P }, f.deps);
  f.advance(OTP_TTL_MS + 1);
  assert.ok(a.ok);
  if (a.ok) assert.deepEqual(await verifyCode({ email: "a@b.in", purpose: P, code: a.code }, f.deps), { ok: false, reason: "expired" });
});

test("5 wrong attempts invalidate even the right code", async () => {
  const f = fake();
  const a = await issueCode({ email: "a@b.in", purpose: P }, f.deps);
  assert.ok(a.ok);
  if (!a.ok) return;
  const wrong = a.code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await verifyCode({ email: "a@b.in", purpose: P, code: wrong }, f.deps);
  assert.equal((await verifyCode({ email: "a@b.in", purpose: P, code: a.code }, f.deps)).ok, false);
});

test("purposes are isolated and unknown email is just invalid", async () => {
  const f = fake();
  const a = await issueCode({ email: "a@b.in", purpose: "RESET" }, f.deps);
  assert.ok(a.ok);
  if (a.ok) assert.equal((await verifyCode({ email: "a@b.in", purpose: "LOGIN", code: a.code }, f.deps)).ok, false);
  assert.deepEqual(await verifyCode({ email: "nobody@b.in", purpose: P, code: "123456" }, f.deps), { ok: false, reason: "invalid" });
});
