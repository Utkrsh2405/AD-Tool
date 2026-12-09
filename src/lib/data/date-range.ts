import { addDays, isValidDay, presetRange, todayIn } from "@/server/analytics/filters";

export type RangePreset = "7d" | "30d" | "custom";
export interface DateRange { from: string; to: string; preset: RangePreset }

type SP = { get(k: string): string | null };

/** URL contract: ?from=YYYY-MM-DD&to=YYYY-MM-DD&preset=7d|30d|custom. Falls back to the last 30 days (IST). */
export function parseDateRange(sp: SP, now: Date = new Date(), tz = "Asia/Kolkata"): DateRange {
  const from = sp.get("from") ?? undefined;
  const to = sp.get("to") ?? undefined;
  const preset = sp.get("preset");
  if (isValidDay(from) && isValidDay(to) && from <= to) return { from, to, preset: "custom" };
  const p: RangePreset = preset === "7d" ? "7d" : "30d";
  const r = presetRange(p, tz, now);
  return { ...r, preset: p };
}

export { addDays, todayIn };
