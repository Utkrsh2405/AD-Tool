import { createHmac } from "node:crypto";
import { db } from "@/server/db";
import { redis } from "@/server/redis";

export interface RateResult {
  ok: boolean;
  retryAfterSec: number;
}

/**
 * Fixed-window counter. Uses Redis when reachable (checked with a short timeout, failures cached
 * for 30s), otherwise the AuthRateLimit table (serverless-safe). FAIL-CLOSED: if neither store
 * works the request is denied.
 */
let redisDownUntil = 0;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function viaRedis(key: string, limit: number, windowSec: number): Promise<RateResult> {
  const r = redis();
  const k = `auth:rl:${key}`;
  const n = await withTimeout(r.incr(k), 700);
  if (n === 1) await withTimeout(r.expire(k, windowSec), 700);
  const ttl = await withTimeout(r.ttl(k), 700);
  if (ttl < 0) await withTimeout(r.expire(k, windowSec), 700); // heal a key that lost its TTL
  return { ok: n <= limit, retryAfterSec: n <= limit ? 0 : Math.max(1, ttl) };
}

async function viaDb(key: string, limit: number, windowSec: number): Promise<RateResult> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowSec * 1000);
  const row = await db.$transaction(async (tx) => {
    const cur = await tx.authRateLimit.findUnique({ where: { key } });
    if (!cur || cur.resetAt <= now) return tx.authRateLimit.upsert({ where: { key }, create: { key, count: 1, resetAt }, update: { count: 1, resetAt } });
    return tx.authRateLimit.update({ where: { key }, data: { count: { increment: 1 } } });
  });
  return { ok: row.count <= limit, retryAfterSec: row.count <= limit ? 0 : Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000)) };
}

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<RateResult> {
  if (Date.now() >= redisDownUntil) {
    try {
      return await viaRedis(key, limit, windowSec);
    } catch {
      redisDownUntil = Date.now() + 30_000;
    }
  }
  try {
    return await viaDb(key, limit, windowSec);
  } catch {
    return { ok: false, retryAfterSec: 60 };
  }
}

/** Hash identifiers before using them as keys or storing them (no raw emails/IPs in Redis keys or DB). */
export function hashKey(v: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "dev").update(v.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/** First entry of x-forwarded-for (set by Vercel and most proxies), else "unknown". */
export function clientIp(h: Headers | null | undefined): string {
  const xff = h?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || h?.get("x-real-ip") || "unknown";
}

/** Convenience: apply the standard per-email AND per-IP limits for an auth action. */
export async function limitAuthAction(action: string, email: string, ip: string, opts: { perEmail?: number; perIp?: number; windowSec?: number } = {}): Promise<RateResult> {
  const w = opts.windowSec ?? 600;
  const a = await rateLimit(`${action}:e:${hashKey(email)}`, opts.perEmail ?? 8, w);
  if (!a.ok) return a;
  return rateLimit(`${action}:ip:${hashKey(ip)}`, opts.perIp ?? 30, w);
}
