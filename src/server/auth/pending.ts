import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived signed token proving "password was correct, code was sent" for the two-step
 * password + email-code login. Not a session. 5 minutes, bound to the user id and email.
 */
const TTL_MS = 5 * 60_000;

interface Payload {
  uid: string;
  email: string;
  exp: number;
  k: "pw-pending";
}

function sign(body: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signPendingToken(uid: string, email: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ uid, email: email.toLowerCase(), exp: now + TTL_MS, k: "pw-pending" } satisfies Payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyPendingToken(token: string | undefined | null, now = Date.now()): { uid: string; email: string } | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (p.k !== "pw-pending" || p.exp <= now) return null;
    return { uid: p.uid, email: p.email };
  } catch {
    return null;
  }
}
