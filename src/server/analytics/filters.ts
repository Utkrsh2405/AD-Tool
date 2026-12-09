import type { SpendCategory } from "@prisma/client";
import type { Channel, CompareMode, DashboardFilters, PaymentFilter } from "@/lib/metrics/types";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 400;
const ALL_CHANNELS: Channel[] = ["META", "GOOGLE"];
const ALL_CATEGORIES: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"];
const COMPARES: CompareMode[] = ["none", "dod", "wow", "mom", "yoy"];
const PAYMENTS: PaymentFilter[] = ["ALL", "COD", "PREPAID"];

/** 'YYYY-MM-DD' -> UTC-midnight Date (how Order.orderDateIst / InsightDaily.date are stored). */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}
export function dateToDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function isValidDay(s: string | undefined): s is string {
  if (!s || !DAY_RE.test(s)) return false;
  const d = dayToDate(s);
  return !Number.isNaN(d.getTime()) && dateToDay(d) === s;
}
export function addDays(day: string, n: number): string {
  const d = dayToDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return dateToDay(d);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((dayToDate(to).getTime() - dayToDate(from).getTime()) / 86400000);
}
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
/** Shift by whole calendar months, clamping the day (31 Mar - 1 month = 28/29 Feb). */
export function shiftMonths(day: string, months: number): string {
  const [y, m, dd] = day.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return dateToDay(new Date(Date.UTC(ny, nm, Math.min(dd, last))));
}
/** Today's calendar day in a timezone. `now` injected for purity. */
export function todayIn(tz: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return dateToDay(now);
  }
}

export function presetRange(
  preset: "today" | "yesterday" | "7d" | "30d" | "mtd" | "last_month" | "qtd" | "fy",
  tz: string,
  now: Date,
): { from: string; to: string } {
  const today = todayIn(tz, now);
  const yest = addDays(today, -1);
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: yest, to: yest };
    case "7d": return { from: addDays(yest, -6), to: yest };
    case "30d": return { from: addDays(yest, -29), to: yest };
    case "mtd": return { from: `${y}-${pad(m)}-01`, to: today };
    case "last_month": {
      const start = shiftMonths(`${y}-${pad(m)}-01`, -1);
      return { from: start, to: addDays(`${y}-${pad(m)}-01`, -1) };
    }
    case "qtd": {
      const qm = Math.floor((m - 1) / 3) * 3 + 1; // calendar quarters == India FY quarters
      return { from: `${y}-${pad(qm)}-01`, to: today };
    }
    case "fy": {
      const fy = m >= 4 ? y : y - 1;
      return { from: `${fy}-04-01`, to: today };
    }
  }
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
function list<T extends string>(v: string | string[] | undefined, allowed: readonly T[]): T[] {
  const raw = (Array.isArray(v) ? v.join(",") : v ?? "").split(",").map((s) => s.trim().toUpperCase());
  const out = allowed.filter((a) => raw.includes(a));
  return out.length ? out : [...allowed];
}

/**
 * Query params: from, to, compare, excl ('0' to include flagged), ch, cat (comma lists), gst ('incl'), pay.
 * Defaults: last 7 complete days ending yesterday (org tz), compare wow.
 */
export function parseFilters(sp: Record<string, string | string[] | undefined>, tz = "Asia/Kolkata"): DashboardFilters {
  const yest = addDays(todayIn(tz), -1);
  let from = first(sp.from);
  let to = first(sp.to);
  if (!isValidDay(from) || !isValidDay(to)) {
    from = addDays(yest, -6);
    to = yest;
  }
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  const cmp = (first(sp.compare) ?? "wow").toLowerCase() as CompareMode;
  const pay = (first(sp.pay) ?? "ALL").toUpperCase() as PaymentFilter;
  return {
    from,
    to,
    compare: COMPARES.includes(cmp) ? cmp : "wow",
    excludeFlagged: first(sp.excl) !== "0",
    channels: list(sp.ch, ALL_CHANNELS),
    categories: list(sp.cat, ALL_CATEGORIES),
    gstView: first(sp.gst) === "incl" ? "incl" : "excl",
    payment: PAYMENTS.includes(pay) ? pay : "ALL",
  };
}

/** from/to are always emitted (their default depends on tz); every other default is omitted. */
export function serializeFilters(f: DashboardFilters): string {
  const p = new URLSearchParams();
  p.set("from", f.from);
  p.set("to", f.to);
  if (f.compare !== "wow") p.set("compare", f.compare);
  if (!f.excludeFlagged) p.set("excl", "0");
  if (f.channels.length !== ALL_CHANNELS.length) p.set("ch", f.channels.join(","));
  if (f.categories.length !== ALL_CATEGORIES.length) p.set("cat", f.categories.join(","));
  if (f.gstView !== "excl") p.set("gst", f.gstView);
  if (f.payment !== "ALL") p.set("pay", f.payment);
  return p.toString();
}

/** dod/wow/mom/yoy shift the window by 1 day / 7 days / 1 calendar month / 1 year. */
export function resolveCompareRange(f: DashboardFilters): { from: string; to: string } | null {
  const shift = (d: string): string | null => {
    switch (f.compare) {
      case "dod": return addDays(d, -1);
      case "wow": return addDays(d, -7);
      case "mom": return shiftMonths(d, -1);
      case "yoy": return shiftMonths(d, -12);
      default: return null;
    }
  };
  // Shift only `from`, then keep the same day count so additive metrics compare like for like.
  const a = shift(f.from);
  return a ? { from: a, to: addDays(a, daysBetween(f.from, f.to)) } : null;
}
