import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Role } from "@prisma/client";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { getSettingStrict } from "@/server/settings/store";
import { isSetupComplete } from "./gate";

/**
 * Who is allowed to change auth settings.
 *  - While setup is INCOMPLETE: the person who passed claimSetup (signed httpOnly cookie, 2 hours).
 *  - After setup: ONLY the platform admin, i.e. the account that completed setup (auth settings are global,
 *    so being OWNER of your own workspace is not enough).
 * Everything else throws. Use `requireAuthAdmin()` at the top of every settings action.
 */
const COOKIE = "adpilot_setup";
const TTL_S = 2 * 60 * 60;

export interface Actor {
  userId: string;
  orgId: string;
  role: Role;
  email: string;
  via: "setup-cookie" | "session";
}

function sig(body: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`setup\0${body}`).digest("base64url");
}

/** Called by claimSetup after the user is created/claimed. */
export async function grantSetupCookie(userId: string): Promise<void> {
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + TTL_S * 1000 })).toString("base64url");
  (await cookies()).set(COOKIE, `${body}.${sig(body)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TTL_S,
  });
}

export async function clearSetupCookie(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

async function setupCookieUserId(): Promise<string | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  const [body, s] = raw?.split(".") ?? [];
  if (!body || !s) return null;
  const a = Buffer.from(s);
  const b = Buffer.from(sig(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { uid: string; exp: number };
    return p.exp > Date.now() ? p.uid : null;
  } catch {
    return null;
  }
}

/** Null when the visitor has a valid setup cookie while setup is incomplete (does not require a session). */
export async function getSetupClaimant(): Promise<{ userId: string; email: string } | null> {
  if (await isSetupComplete()) return null;
  const uid = await setupCookieUserId();
  if (!uid) return null;
  const u = await db.user.findUnique({ where: { id: uid }, select: { id: true, email: true } });
  return u ? { userId: u.id, email: u.email } : null;
}

export async function requireAuthAdmin(): Promise<Actor> {
  const claimant = await getSetupClaimant();
  let userId: string | undefined;
  let via: Actor["via"] = "setup-cookie";
  if (claimant) userId = claimant.userId;
  else {
    const s = await auth();
    userId = (s?.user as { id?: string } | undefined)?.id;
    via = "session";
  }
  if (!userId) throw new Error("Please sign in first.");
  if (via === "session" && !(await isPlatformAdmin(userId))) throw new Error("Only the account that set up this app can change sign-in settings.");
  const m = await db.membership.findFirst({ where: { userId, role: { in: ["OWNER", "ADMIN"] } }, orderBy: { id: "asc" }, include: { user: { select: { email: true } } } });
  if (!m) throw new Error("No workspace found for this account.");
  return { userId, orgId: m.orgId, role: m.role, email: m.user.email, via };
}

/** The platform admin is the user who completed first-run setup (app.setup.completedByUserId). */
export async function isPlatformAdmin(userId: string | undefined | null): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await getSettingStrict("app.setup"))?.completedByUserId === userId;
  } catch {
    return false;
  }
}
