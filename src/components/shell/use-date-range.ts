"use client";
import { useContext } from "react";
import { DateRangeContext, type DateRangeState } from "./date-range-provider";

/** Current global date range (from the URL). Must be used under <DateRangeProvider> (mounted by AppShell). */
export function useDateRange(): DateRangeState {
  const ctx = useContext(DateRangeContext);
  if (!ctx) throw new Error("useDateRange must be used inside <DateRangeProvider>");
  return ctx;
}
