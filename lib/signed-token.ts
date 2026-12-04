import { createHmac, timingSafeEqual } from "node:crypto";

function authSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be configured.");
  return secret;
}

/** Deterministic HMAC token for unauthenticated, read-only resource URLs such as Merchant Center feeds. */
export function signResource(purpose: string, resourceId: string) {
  return createHmac("sha256", authSecret()).update(`${purpose}:${resourceId}`).digest("base64url");
}

export function verifyResourceSignature(purpose: string, resourceId: string, token: string) {
  const expected = Buffer.from(signResource(purpose, resourceId));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
