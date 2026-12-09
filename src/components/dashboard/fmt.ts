import { formatInr, formatNumberIndian } from "@/lib/format";
import type { MetricFormat, MetricValues } from "@/lib/metrics/types";

/** Percent metrics from the engine are FRACTIONS (cod_pct = 0.425 -> "42.5%"). */
export function formatMetric(v: number | null | undefined, format: MetricFormat, indian = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  switch (format) {
    case "inr": return formatInr(v, { compact: true, indian });
    case "percent": return `${(v * 100).toFixed(1)}%`;
    case "multiplier": return `${v.toFixed(2)}x`;
    default: return formatNumberIndian(v, Math.abs(v) < 100 && !Number.isInteger(v) ? 1 : 0);
  }
}

/** Relative change in %, or null when there is nothing sensible to compare. */
export function deltaPct(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || !Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export function deltaTone(delta: number | null, higherIsBetter: boolean): "good" | "bad" | "flat" {
  if (delta === null || Math.abs(delta) < 0.05) return "flat";
  return (delta > 0) === higherIsBetter ? "good" : "bad";
}

export const TONE_CLASS = {
  good: "text-success",
  bad: "text-danger",
  flat: "text-muted",
} as const;

/** First defined numeric value among alternative metric keys (engine key names may vary slightly). */
export function pick(v: MetricValues | undefined, ...keys: string[]): number | null {
  if (!v) return null;
  for (const k of keys) {
    const x = v[k];
    if (typeof x === "number" && Number.isFinite(x)) return x;
  }
  return null;
}

export const inrCompact = (n: number, indian = true) => formatInr(n, { compact: true, indian });
