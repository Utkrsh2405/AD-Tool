"use client";
import { useCallback, useEffect, useState } from "react";

/** Seconds-left counter. `start(n)` begins at n and ticks to 0. */
export function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = window.setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left]);
  const start = useCallback((s: number) => setLeft(Math.max(0, Math.ceil(s))), []);
  return { left, start };
}
