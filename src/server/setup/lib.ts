import { createHash, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/auth-setup/contract";
import { clientIp, hashKey, rateLimit } from "@/server/auth/rate-limit";
import { requireAuthAdmin, type Actor } from "./actor";

export const fail = (error: string, extra: { fieldErrors?: Record<string, string>; retryAfterSec?: number } = {}): ActionResult<never> => ({ ok: false, error, ...extra });

export async function ipOf(): Promise<string> {
  try {
    return clientIp(await headers());
  } catch {
    return "unknown";
  }
}

export function safeEqual(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

/** Runs `fn` with an authorised actor; turns thrown permission errors into friendly results. */
export async function withAdmin<T>(fn: (actor: Actor) => Promise<ActionResult<T>>, limit?: { key: string; max: number }): Promise<ActionResult<T>> {
  let actor: Actor;
  try {
    actor = await requireAuthAdmin();
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Please sign in first.");
  }
  if (limit) {
    const r = await rateLimit(`setup:${limit.key}:${hashKey(actor.userId)}`, limit.max, 600);
    if (!r.ok) return fail(`Too many tries. Please wait ${r.retryAfterSec} seconds.`, { retryAfterSec: r.retryAfterSec });
  }
  try {
    return await fn(actor);
  } catch (e) {
    console.warn("[setup] action failed:", e instanceof Error ? e.name : "error");
    // Name the missing or malformed key (never its value): this is a common first-deploy mistake.
    const key = e instanceof Error ? /^ENCRYPTION_KEY_V\d+ (is not set|must be 32 bytes)/.exec(e.message)?.[0] : undefined;
    if (key) return fail(`Setup cannot save: ${key}. Fix it in your environment variables, redeploy, then try again.`);
    return fail("Something went wrong on our side. Please try again.");
  }
}

export const isProd = () => process.env.NODE_ENV === "production";
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
