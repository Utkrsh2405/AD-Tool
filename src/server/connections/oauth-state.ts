import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Platform } from "@prisma/client";

export interface OAuthStatePayload {
  orgId: string;
  userId: string;
  platform: Platform;
  nonce: string;
  shop?: string;
  /** Origin used for the redirect URI at /start; /callback reuses it so both always match. */
  origin?: string;
  exp: number; // epoch ms
}

const TTL_MS = 10 * 60_000;
const secret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return s;
};
const sign = (body: string) => createHmac("sha256", secret()).update(body).digest("base64url");

/** Signed, short-lived `state`. The nonce is also stored in an httpOnly cookie (CSRF binding). */
export function createState(p: Omit<OAuthStatePayload, "nonce" | "exp">) {
  const nonce = randomBytes(16).toString("hex");
  const body = Buffer.from(JSON.stringify({ ...p, nonce, exp: Date.now() + TTL_MS })).toString("base64url");
  return { state: `${body}.${sign(body)}`, nonce };
}

export function verifyState(state: string, cookieNonce: string | undefined): OAuthStatePayload {
  const [body, sig] = state.split(".");
  if (!body || !sig) throw new Error("Malformed state");
  const expected = sign(body);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
    throw new Error("Bad state signature");
  const p = JSON.parse(Buffer.from(body, "base64url").toString()) as OAuthStatePayload;
  if (p.exp < Date.now()) throw new Error("State expired");
  if (!cookieNonce || cookieNonce !== p.nonce) throw new Error("State/cookie mismatch");
  return p;
}
