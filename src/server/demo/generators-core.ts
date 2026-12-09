/** Shared pure helpers for demo data: deterministic PRNG, calendar and seasonality. No db / network. */

export type Rng = () => number;

/** mulberry32: tiny deterministic PRNG so demo data is identical on every load. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (r: Rng, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
export const between = (r: Rng, lo: number, hi: number): number => lo + r() * (hi - lo);
export const pick = <T,>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];
export const chance = (r: Rng, p: number): boolean => r() < p;
export const round2 = (x: number): number => Math.round(x * 100) / 100;
/** Rounds up or down at random so small expected values still average out. */
export const stoch = (r: Rng, x: number): number => Math.floor(x + r());

export function weighted<T>(r: Rng, items: readonly { v: T; w: number }[]): T {
  let total = 0;
  for (const i of items) total += i.w;
  let x = r() * total;
  for (const i of items) {
    x -= i.w;
    if (x <= 0) return i.v;
  }
  return items[items.length - 1].v;
}

export const DEMO_DAYS = 90;
const DAY_MS = 86_400_000;

/** Today's calendar day (YYYY-MM-DD) in India. */
export function istDay(now: Date): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export function addDaysStr(day: string, n: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** Oldest first, ending on `today`. */
export function dayList(today: string, n = DEMO_DAYS): string[] {
  return Array.from({ length: n }, (_, i) => addDaysStr(today, i - (n - 1)));
}

export const dowOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Index of the Diwali-style festive peak inside the window (about four weeks ago). */
export function festiveCenter(n = DEMO_DAYS): number {
  return n - 1 - 27;
}

/** 1.0 normally; rises to ~2.1 at the festive peak. */
export function festiveFactor(i: number, n = DEMO_DAYS): number {
  const z = (i - festiveCenter(n)) / 3.2;
  return 1 + 1.1 * Math.exp(-z * z);
}

export const isFestiveDay = (i: number, n = DEMO_DAYS): boolean => festiveFactor(i, n) > 1.35;

/** Weekend-heavy shopping pattern (Sun..Sat). */
const DOW_FACTOR = [1.12, 0.95, 0.9, 0.92, 0.96, 1.0, 1.1];
export const dowFactor = (day: string): number => DOW_FACTOR[dowOf(day)];
