import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export type CodePurpose = "LOGIN" | "RESET" | "SETUP_VERIFY";

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60_000;

export interface CodeRow {
  id: string;
  email: string;
  purpose: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
}

/** Storage + clock seam so the rules can be unit-tested without a database. */
export interface OtpDeps {
  now(): Date;
  latest(email: string, purpose: CodePurpose): Promise<CodeRow | null>;
  create(row: { email: string; purpose: CodePurpose; codeHash: string; expiresAt: Date; ipHash: string | null }): Promise<void>;
  /** Mark every unconsumed code for this email+purpose as consumed. */
  invalidateAll(email: string, purpose: CodePurpose, at: Date): Promise<void>;
  /** Atomically add 1 to attempts and return the new value. */
  bumpAttempts(id: string): Promise<number>;
  /** Atomically consume a code; false when someone else already consumed it. */
  consume(id: string, at: Date): Promise<boolean>;
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export function hashCode(email: string, purpose: CodePurpose, code: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`otp\0${normalizeEmail(email)}\0${purpose}\0${code}`).digest("hex");
}

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type IssueResult = { ok: true; code: string; expiresAt: Date } | { ok: false; reason: "cooldown"; retryAfterSec: number };

/** Creates a fresh 6-digit code (previous codes are invalidated). Caller emails it; the plain code is never stored. */
export async function issueCode(
  input: { email: string; purpose: CodePurpose; ipHash?: string | null },
  deps: OtpDeps = prismaOtpDeps,
): Promise<IssueResult> {
  const email = normalizeEmail(input.email);
  const now = deps.now();
  const last = await deps.latest(email, input.purpose);
  if (last) {
    const wait = last.createdAt.getTime() + OTP_RESEND_COOLDOWN_MS - now.getTime();
    if (wait > 0) return { ok: false, reason: "cooldown", retryAfterSec: Math.ceil(wait / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await deps.invalidateAll(email, input.purpose, now);
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  await deps.create({ email, purpose: input.purpose, codeHash: hashCode(email, input.purpose, code), expiresAt, ipHash: input.ipHash ?? null });
  return { ok: true, code, expiresAt };
}

/** One generic failure reason on purpose: callers must not reveal whether a code existed. */
export type VerifyResult = { ok: true } | { ok: false; reason: "invalid" | "expired" | "too_many_attempts" };

export async function verifyCode(
  input: { email: string; purpose: CodePurpose; code: string },
  deps: OtpDeps = prismaOtpDeps,
): Promise<VerifyResult> {
  const email = normalizeEmail(input.email);
  const code = input.code.replace(/\s+/g, "");
  const now = deps.now();
  const row = await deps.latest(email, input.purpose);
  if (!row || row.consumedAt) return { ok: false, reason: "invalid" };
  if (row.expiresAt <= now) return { ok: false, reason: "expired" };
  if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };
  // Count the attempt BEFORE comparing so parallel guesses cannot exceed the limit.
  const attempts = await deps.bumpAttempts(row.id);
  if (attempts > OTP_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };
  const matches = /^\d{6}$/.test(code) && safeEq(hashCode(email, input.purpose, code), row.codeHash);
  if (!matches) {
    if (attempts >= OTP_MAX_ATTEMPTS) await deps.invalidateAll(email, input.purpose, now);
    return { ok: false, reason: attempts >= OTP_MAX_ATTEMPTS ? "too_many_attempts" : "invalid" };
  }
  if (!(await deps.consume(row.id, now))) return { ok: false, reason: "invalid" }; // single use
  return { ok: true };
}

/** Prisma-backed implementation. Imported lazily so unit tests do not load the DB client. */
export const prismaOtpDeps: OtpDeps = {
  now: () => new Date(),
  async latest(email, purpose) {
    const { db } = await import("@/server/db");
    return db.loginCode.findFirst({ where: { email, purpose }, orderBy: { createdAt: "desc" } });
  },
  async create(row) {
    const { db } = await import("@/server/db");
    await db.loginCode.create({ data: row });
  },
  async invalidateAll(email, purpose, at) {
    const { db } = await import("@/server/db");
    await db.loginCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: at } });
  },
  async bumpAttempts(id) {
    const { db } = await import("@/server/db");
    const r = await db.loginCode.update({ where: { id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
    return r.attempts;
  },
  async consume(id, at) {
    const { db } = await import("@/server/db");
    const r = await db.loginCode.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: at } });
    return r.count === 1;
  },
};

/** Housekeeping: delete codes older than a day. Safe to call from a cron. */
export async function purgeOldCodes(): Promise<number> {
  const { db } = await import("@/server/db");
  const r = await db.loginCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 3600_000) } } });
  return r.count;
}
