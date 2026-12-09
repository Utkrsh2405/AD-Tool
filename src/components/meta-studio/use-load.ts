"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Res } from "@/server/meta-studio/types";

/** Loads data from a server action with loading / error / reload. Ignores stale responses. */
export function useLoad<T>(fn: () => Promise<Res<T>>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async (quiet = false) => {
    const id = ++seq.current;
    if (!quiet) setLoading(true);
    try {
      const r = await fn();
      if (id !== seq.current) return;
      if (r.ok) { setData(r.data); setError(null); } else setError(r.error);
    } catch {
      if (id === seq.current) setError("Something went wrong loading this. Please try again.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, deps);
  useEffect(() => { void run(); }, [run]);
  return { data, error, loading, reload: (quiet = true) => run(quiet), setData };
}
