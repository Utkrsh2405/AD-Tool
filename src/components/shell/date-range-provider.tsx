"use client";
import { createContext, useEffect, useMemo, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { usesGlobalRange } from "./global-range-paths";
import { activePreset, presetRange, todayIn, type PresetKey } from "@/components/dashboard/presets";

export interface DateRangeState {
  from: string;
  to: string;
  /** Matching quick range, or null for custom dates. */
  preset: PresetKey | null;
  tz: string;
  today: string;
  setRange: (r: { from: string; to: string }) => void;
  setPreset: (p: PresetKey) => void;
}

export const DateRangeContext = createContext<DateRangeState | null>(null);
const STORE_KEY = "date-range";
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const validDay = (d: string | null): d is string => {
  if (!d || !DAY.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`).getTime();
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
};

/**
 * URL params `from`, `to` (YYYY-MM-DD, org timezone) and `preset` are the single source of truth.
 * With no params the range defaults to the last 30 days (not written to the URL until the user picks one).
 */
export function DateRangeProvider({ tz, children }: { tz: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const spKey = sp.toString();
  const today = todayIn(tz);

  const value = useMemo<DateRangeState>(() => {
    const f = sp.get("from");
    const t = sp.get("to");
    let range = presetRange("30d", tz);
    if (validDay(f) && validDay(t) && f <= t) range = { from: f, to: t };
    else {
      const p = sp.get("preset") as PresetKey | null;
      if (p && ["today", "yesterday", "7d", "30d", "mtd", "last_month", "qtd", "fy"].includes(p)) range = presetRange(p, tz);
    }
    const write = (r: { from: string; to: string }, preset?: PresetKey) => {
      const next = new URLSearchParams(spKey);
      next.set("from", r.from);
      next.set("to", r.to);
      if (preset) next.set("preset", preset); else next.delete("preset");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    };
    return {
      ...range,
      preset: activePreset(range.from, range.to, tz),
      tz,
      today,
      setRange: (r) => write(r, activePreset(r.from, r.to, tz) ?? undefined),
      setPreset: (p) => write(presetRange(p, tz), p),
    };
  }, [sp, spKey, tz, today, router, pathname]);

  // Keep the chosen range while moving between pages: sidebar links carry no params, so restore the last one.
  const hasParams = !!(sp.get("from") || sp.get("to") || sp.get("preset"));
  useEffect(() => {
    if (!usesGlobalRange(pathname)) return;
    try {
      if (hasParams) { if (validDay(sp.get("from")) && validDay(sp.get("to"))) sessionStorage.setItem(STORE_KEY, spKey); return; }
      const saved = sessionStorage.getItem(STORE_KEY);
      if (!saved) return;
      const q = new URLSearchParams(saved);
      const next = new URLSearchParams(spKey);
      for (const k of ["from", "to", "preset"]) { const v = q.get(k); if (v) next.set(k, v); }
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    } catch { /* storage unavailable */ }
  }, [pathname, hasParams, spKey, router]);

  return <DateRangeContext.Provider value={value}>{children}</DateRangeContext.Provider>;
}

