import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import type { NextRequest, NextResponse } from "next/server";
import type { Platform } from "@prisma/client";

const statePayloadSchema = z.object({
  platform: z.enum(["SHOPIFY", "META", "GOOGLE_ADS"]),
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  expiresAt: z.number().int(),
  nonce: z.string().min(32),
});

export class OAuthStateError extends Error {
  constructor(message = "OAuth state validation failed.") {
    super(message);
    this.name = "OAuthStateError";
  }
}

function authSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be configured.");
  return secret;
}

function stateCookieName(platform: Platform) {
  return `oauth_state_${platformSlug(platform)}`;
}

export function platformSlug(platform: Platform) {
  if (platform === "GOOGLE_ADS") return "google-ads";
  return platform.toLowerCase();
}

function sign(payload: string) {
  return createHmac("sha256", authSecret()).update(payload).digest("base64url");
}

function constantTimeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function createOAuthState(
  platform: Platform,
  workspaceId: string,
  userId: string,
) {
  const payload = Buffer.from(
    JSON.stringify({
      platform,
      workspaceId,
      userId,
      expiresAt: Date.now() + 10 * 60 * 1000,
      nonce: randomBytes(24).toString("base64url"),
    }),
  ).toString("base64url");
  return { state: `${payload}.${sign(payload)}`, cookieName: stateCookieName(platform) };
}

export function setOAuthStateCookie(
  response: NextResponse,
  platform: Platform,
  state: string,
) {
  response.cookies.set(stateCookieName(platform), state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: `/api/integrations/${platformSlug(platform)}/callback`,
    maxAge: 10 * 60,
  });
}

export function clearOAuthStateCookie(
  response: NextResponse,
  platform: Platform,
) {
  response.cookies.set(stateCookieName(platform), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: `/api/integrations/${platformSlug(platform)}/callback`,
    maxAge: 0,
  });
}

export function verifyOAuthState(
  request: NextRequest,
  platform: Platform,
) {
  const state = request.nextUrl.searchParams.get("state");
  const cookie = request.cookies.get(stateCookieName(platform))?.value;
  if (!state || !cookie || !constantTimeEqual(state, cookie)) {
    throw new OAuthStateError();
  }

  const [encodedPayload, signature, ...extra] = state.split(".");
  if (!encodedPayload || !signature || extra.length > 0) {
    throw new OAuthStateError();
  }
  if (!constantTimeEqual(sign(encodedPayload), signature)) {
    throw new OAuthStateError();
  }

  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    throw new OAuthStateError();
  }

  const parsed = statePayloadSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.platform !== platform ||
    parsed.data.expiresAt <= Date.now()
  ) {
    throw new OAuthStateError();
  }
  return parsed.data;
}
