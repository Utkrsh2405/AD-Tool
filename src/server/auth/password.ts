import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";

/** Stored format: scrypt$N$r$p$saltB64$hashB64 (params travel with the hash so they can be raised later). */
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

function derive(password: string, salt: Buffer, n: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize("NFKC"), salt, keylen, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !n || !r || !p || !saltB64 || !hashB64) return false;
  try {
    const expected = Buffer.from(hashB64, "base64");
    const got = await derive(password, Buffer.from(saltB64, "base64"), Number(n), Number(r), Number(p), expected.length);
    return got.length === expected.length && timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

/** True when the stored hash uses weaker params than current and should be re-hashed after a successful login. */
export function needsRehash(stored: string): boolean {
  const [alg, n] = stored.split("$");
  return alg !== "scrypt" || Number(n) < N;
}

let dummy: Promise<string> | undefined;
/** Burn the same CPU as a real check when the account does not exist (no timing-based user enumeration). */
export async function dummyVerify(password: string): Promise<false> {
  dummy ??= hashPassword("not-a-real-password-for-timing");
  await verifyPassword(password, await dummy);
  return false;
}

const COMMON = new Set(
  (
    "password,password1,password12,password123,password1234,1234567890,12345678910,0123456789,qwertyuiop,qwerty123,qwerty1234,1q2w3e4r5t," +
    "iloveyou12,iloveyou123,admin12345,administrator,welcome123,welcome1234,letmein123,letmein1234,passw0rd12,p@ssw0rd123,abc1234567,abcd123456," +
    "111111111,1111111111,0000000000,123456789a,987654321,9876543210,changeme123,change_me123,adpilot123,adpilot1234,adpilotindia,shopify123,facebook123," +
    "google12345,india12345,india123456,india@12345,cricket123,krishna123,sachin1234,monkey1234,dragon1234,football123,baseball123,superman123,trustno1234,whatever123"
  ).split(","),
);

export interface PasswordStrength {
  ok: boolean;
  /** 0 (bad) to 4 (great), for a simple meter. */
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too weak" | "Weak" | "Okay" | "Good" | "Strong";
  /** Plain-English tip, empty when fine. */
  tip: string;
}

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

export function checkPasswordStrength(pw: string, context: { email?: string } = {}): PasswordStrength {
  const mk = (score: PasswordStrength["score"], tip: string, ok: boolean): PasswordStrength => ({
    ok,
    score,
    label: (["Too weak", "Weak", "Okay", "Good", "Strong"] as const)[score],
    tip,
  });
  if (pw.length < MIN_PASSWORD_LENGTH) return mk(pw.length < 6 ? 0 : 1, `Use at least ${MIN_PASSWORD_LENGTH} characters. A short sentence works well.`, false);
  if (pw.length > MAX_PASSWORD_LENGTH) return mk(0, "That is too long. Keep it under 200 characters.", false);
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(pw) || /^(0123456789|1234567890|abcdefghij|qwertyuiop)/.test(lower))
    return mk(0, "That password is very common. Try a few unrelated words instead.", false);
  const local = context.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return mk(1, "Do not use your email name inside your password.", false);
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  const uniq = new Set(pw).size;
  let score = 1;
  if (pw.length >= 12 && classes >= 2 && uniq >= 6) score = 2;
  if (pw.length >= 14 && classes >= 2 && uniq >= 8) score = 3;
  if (pw.length >= 18 || (pw.length >= 14 && classes >= 3 && uniq >= 10)) score = 4;
  return mk(score as 1 | 2 | 3 | 4, score <= 1 ? "Add a few more characters or another word to make it stronger." : "", true);
}
