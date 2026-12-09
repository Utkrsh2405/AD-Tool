import { redis } from "@/server/redis";

/** Thrown by connectors on HTTP 429 / platform throttle codes. Workers re-queue with `retryAfterMs`. */
export class RateLimitError extends Error {
  constructor(
    public readonly retryAfterMs: number,
    message = "Rate limited",
  ) {
    super(message);
    this.name = "RateLimitError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pause every caller sharing `key` (e.g. "meta:act_123") for ms. */
export async function pauseFor(key: string, ms: number) {
  const r = redis();
  const px = Math.max(1000, Math.ceil(ms));
  // Never shorten an existing longer pause.
  if ((await r.pttl(`rl:pause:${key}`)) >= px) return;
  await r.set(`rl:pause:${key}`, "1", "PX", px);
}

/** Wait out an active pause. Call before every outbound API request. */
export async function waitIfPaused(key: string, maxWaitMs = 120_000) {
  const r = redis();
  const started = Date.now();
  for (;;) {
    const ttl = await r.pttl(`rl:pause:${key}`);
    if (ttl <= 0) return;
    if (Date.now() - started + ttl > maxWaitMs) throw new RateLimitError(ttl, `Paused: ${key}`);
    await sleep(Math.min(ttl, 5000));
  }
}

/** Simple min-interval throttle shared across worker processes. */
export async function throttle(key: string, minIntervalMs: number) {
  const r = redis();
  for (;;) {
    const ok = await r.set(`rl:slot:${key}`, "1", "PX", minIntervalMs, "NX");
    if (ok) return;
    const ttl = await r.pttl(`rl:slot:${key}`);
    await sleep(Math.max(10, ttl));
  }
}
