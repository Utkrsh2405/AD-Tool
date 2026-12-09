"use client";
import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { parseDateRange, type DateRange } from "./date-range";

/** Reads the global date range from the URL (the shell owns writing it). */
export function useDateRange(): DateRange {
  const sp = useSearchParams();
  const key = sp.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => parseDateRange(sp), [key]);
}
