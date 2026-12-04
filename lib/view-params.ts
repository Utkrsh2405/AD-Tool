import type { CampaignCategory } from "@prisma/client";
import type { DashboardFilters, DateRange } from "@/lib/analytics/dashboard";

export type SearchParamRecord = Record<string, string | string[] | undefined>;

export const dayMs = 24 * 60 * 60 * 1000;
export const spendCategories: Array<CampaignCategory | "ALL"> = [
  "ALL",
  "PERFORMANCE",
  "BRANDING",
  "RETENTION",
  "UNCLASSIFIED",
];

export function firstParam(value: string | string[] | null | undefined) {
  return Array.isArray(value) ? value[0] : value ?? undefined;
}

export function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function parseIsoDate(value: string | undefined, fallback: Date) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || isoDate(parsed) !== value ? fallback : parsed;
}

export type ResolvedRange = {
  rangeStart: Date;
  rangeEnd: Date;
  periodDays: number;
  currentRange: DateRange;
  previousRange: DateRange;
};

/** Inclusive start/end dates from `start`/`end` params, defaulting to the last 7 days and capped at 365 days. */
export function resolveDateRange(
  get: (key: string) => string | undefined,
  now = new Date(),
): ResolvedRange {
  const today = startOfUtcDay(now);
  const defaultStart = new Date(today.getTime() - 6 * dayMs);
  const rangeStart = startOfUtcDay(parseIsoDate(get("start"), defaultStart));
  let rangeEnd = startOfUtcDay(parseIsoDate(get("end"), today));
  if (rangeEnd < rangeStart) rangeEnd = rangeStart;
  if ((rangeEnd.getTime() - rangeStart.getTime()) / dayMs >= 365) {
    rangeEnd = new Date(rangeStart.getTime() + 364 * dayMs);
  }
  const endExclusive = new Date(rangeEnd.getTime() + dayMs);
  const periodDays = Math.floor((endExclusive.getTime() - rangeStart.getTime()) / dayMs);
  return {
    rangeStart,
    rangeEnd,
    periodDays,
    currentRange: { start: rangeStart, endExclusive },
    previousRange: {
      start: new Date(rangeStart.getTime() - periodDays * dayMs),
      endExclusive: rangeStart,
    },
  };
}

export function resolveDashboardFilters(get: (key: string) => string | undefined): DashboardFilters {
  const requestedCategory = get("spendCategory");
  const spendCategory = spendCategories.includes(requestedCategory as CampaignCategory | "ALL")
    ? (requestedCategory as DashboardFilters["spendCategory"])
    : "ALL";
  return {
    includeTest: get("includeTest") === "on",
    includeCancelled: get("includeCancelled") === "on",
    noteContains: (get("excludeNote") ?? "").trim().slice(0, 120),
    excludeChannel: (get("excludeChannel") ?? "").trim().slice(0, 120),
    spendCategory,
  };
}

export function paramGetter(params: SearchParamRecord) {
  return (key: string) => firstParam(params[key]);
}
