import { addDays, dateToDay, shiftMonths } from "@/server/analytics/filters";

/** Small 5-field cron matcher (minute hour day-of-month month day-of-week), evaluated in IST (UTC+5:30, no DST). */
const IST_OFFSET_MIN = 330;
const RANGES: [number, number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

export interface Parsed { sets: Set<number>[]; domStar: boolean; dowStar: boolean }

function parseField(f: string, [lo, hi]: [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of f.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) return null;
    let a = lo;
    let b = hi;
    if (m[1] !== "*") {
      const [x, y] = m[1].split("-").map(Number);
      a = x;
      b = y ?? (m[2] ? hi : x); // "5/10" means 5,15,25...
    }
    if (a < lo || b > hi || a > b) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out.size ? out : null;
}

export function parseCron(expr: string): Parsed | null {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const sets: Set<number>[] = [];
  for (let i = 0; i < 5; i++) {
    const s = parseField(f[i], RANGES[i]);
    if (!s) return null;
    sets.push(s);
  }
  if (sets[4].has(7)) sets[4].add(0);
  return { sets, domStar: f[2].startsWith("*"), dowStar: f[4].startsWith("*") };
}

export interface IstParts { minute: number; hour: number; dom: number; month: number; dow: number; day: string }
export function istParts(d: Date): IstParts {
  const s = new Date(d.getTime() + IST_OFFSET_MIN * 60000);
  return { minute: s.getUTCMinutes(), hour: s.getUTCHours(), dom: s.getUTCDate(), month: s.getUTCMonth() + 1, dow: s.getUTCDay(), day: dateToDay(s) };
}

export function cronMatches(p: Parsed, t: IstParts): boolean {
  const [mi, h, dom, mo, dow] = p.sets;
  if (!mi.has(t.minute) || !h.has(t.hour) || !mo.has(t.month)) return false;
  const d1 = dom.has(t.dom);
  const d2 = dow.has(t.dow);
  // Standard cron: when both day fields are restricted, either may match.
  if (!p.domStar && !p.dowStar) return d1 || d2;
  return d1 && d2;
}

/** The most recent scheduled minute within the last `windowMin` minutes (inclusive of this minute), or null. */
export function latestFire(expr: string, now: Date, windowMin = 15): Date | null {
  const p = parseCron(expr);
  if (!p) return null;
  const minute = Math.floor(now.getTime() / 60000) * 60000;
  for (let i = 0; i < windowMin; i++) {
    const at = new Date(minute - i * 60000);
    if (cronMatches(p, istParts(at))) return at;
  }
  return null;
}

export type Cadence = "daily" | "weekly" | "monthly";
export function cadenceOf(expr: string): Cadence {
  const p = parseCron(expr);
  if (!p) return "daily";
  if (!p.domStar) return "monthly";
  if (!p.dowStar) return "weekly";
  return "daily";
}

/**
 * The reporting period a run at `fire` covers, in IST days: daily = yesterday, weekly = the 7 days before today,
 * monthly = the previous calendar month. Always complete days, never today.
 */
export function periodFor(cadence: Cadence, fire: Date): { from: string; to: string } {
  const today = istParts(fire).day;
  if (cadence === "daily") { const y = addDays(today, -1); return { from: y, to: y }; }
  if (cadence === "weekly") return { from: addDays(today, -7), to: addDays(today, -1) };
  const first = `${today.slice(0, 7)}-01`;
  return { from: shiftMonths(first, -1), to: addDays(first, -1) };
}

/** Presets offered in the UI (all evaluated in IST). */
export const SCHEDULE_PRESETS = {
  daily: { label: "Every day at 9:00 AM", cron: "0 9 * * *" },
  weekly: { label: "Every Monday at 9:00 AM", cron: "0 9 * * 1" },
  monthly: { label: "1st of every month at 9:00 AM", cron: "0 9 1 * *" },
} as const;
