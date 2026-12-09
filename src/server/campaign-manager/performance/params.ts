import { parseDateRange } from "@/lib/data/date-range";
import { parsePlatform, type Plat } from "./metrics";
import type { Range } from "./query";

export type SP = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Global date range + platform toggle from the URL (from, to, preset, platform). */
export function readParams(sp: SP): { range: Range; platform: Plat; preset: string } {
  const r = parseDateRange({ get: (k: string) => one(sp[k]) ?? null });
  return { range: { from: r.from, to: r.to }, platform: parsePlatform(sp.platform), preset: r.preset };
}

/** Current query string with some keys replaced (undefined removes the key). */
export function hrefWith(path: string, sp: SP, over: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const s = one(v); if (s) q.set(k, s); }
  for (const [k, v] of Object.entries(over)) { if (v === undefined) q.delete(k); else q.set(k, v); }
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
