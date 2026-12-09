import { db } from "@/server/db";
import { dummyVerify, hashPassword, needsRehash, verifyPassword } from "./password";
import { limitAuthAction } from "./rate-limit";

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 15 * 60_000;

export type PasswordCheck =
  | { ok: true; user: { id: string; email: string; name: string | null; sessionVersion: number } }
  | { ok: false; code: "invalid" | "locked" | "rate_limited"; retryAfterSec?: number };

/**
 * Step-1 of password login (also used by the two-step flow). Constant-ish time for unknown emails,
 * per-email + per-IP throttling, lockout of 15 minutes after 5 wrong passwords.
 */
export async function checkPasswordLogin(emailIn: string, password: string, ip: string): Promise<PasswordCheck> {
  const email = emailIn.trim().toLowerCase();
  if (!email || !password || password.length > 500) return { ok: false, code: "invalid" };
  const rl = await limitAuthAction("pwlogin", email, ip, { perEmail: 20, perIp: 60, windowSec: 900 });
  if (!rl.ok) return { ok: false, code: "rate_limited", retryAfterSec: rl.retryAfterSec };

  const user = await db.user.findUnique({ where: { email } });
  if (!user?.passwordHash) {
    await dummyVerify(password);
    return { ok: false, code: "invalid" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await dummyVerify(password);
    return { ok: false, code: "invalid" }; // same answer as an unknown email: a lock must not reveal the account
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const count = user.failedLoginCount + 1;
    const lock = count >= MAX_FAILED_LOGINS;
    await db.user.update({
      where: { id: user.id },
      data: lock ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } : { failedLoginCount: count },
    });
    return { ok: false, code: "invalid" };
  }
  await db.user.update({
    where: { id: user.id },
    data: {
      failedLoginCount: 0,
      lockedUntil: null,
      ...(needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(password), passwordUpdatedAt: new Date() } : {}),
    },
  });
  return { ok: true, user: { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion } };
}
