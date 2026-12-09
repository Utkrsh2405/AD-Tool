import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Static guards for security-relevant behaviour that needs a DB/session to run for real.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("production OTP requires a recorded successful test email", () => {
  const s = read("./methods.ts");
  assert.match(s, /email\.verifiedAt/);
  assert.match(s, /isProd\(\)/);
});
test("test email records verifiedAt; provider changes clear it", () => {
  const s = read("./email.ts");
  assert.equal((s.match(/deleteSetting\("email\.verifiedAt"\)/g) ?? []).length, 2);
  assert.match(s, /setSetting\("email\.verifiedAt"/);
});
test("dev falls back to an on-screen code for any send failure", () => {
  const s = read("../notify.ts");
  assert.equal((s.match(/NODE_ENV === "development"\) return \{ ok: true, devCode: code \}/g) ?? []).length, 2);
});
test("a locked account gets no distinct reply", () => {
  assert.doesNotMatch(read("../auth-flows/password-login.ts"), /locked/);
  assert.doesNotMatch(read("../../components/auth/login-form.tsx"), /c === "locked"/);
});
