"use client";
import { useCallback, useEffect, useState } from "react";
import type { SortState } from "./types";

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
export const storageKey = (tableId: string) => `adpilot:table:${tableId}:columns`;

/** Resolve visibility: saved choices win; unknown/new columns fall back to defaults; at least one stays visible. */
export function resolveVisibility(
  cols: Array<{ id: string; defaultVisible?: boolean }>,
  saved: Record<string, boolean> | null,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const c of cols) out[c.id] = saved && typeof saved[c.id] === "boolean" ? saved[c.id] : c.defaultVisible !== false;
  if (cols.length && !cols.some((c) => out[c.id])) out[cols[0].id] = true;
  return out;
}

export function loadVisibility(storage: StorageLike | null, tableId: string, cols: Array<{ id: string; defaultVisible?: boolean }>) {
  let saved: Record<string, boolean> | null = null;
  try {
    const raw = storage?.getItem(storageKey(tableId));
    if (raw) { const p = JSON.parse(raw); if (p && typeof p === "object") saved = p; }
  } catch { /* corrupt value: ignore */ }
  return resolveVisibility(cols, saved);
}

export function saveVisibility(storage: StorageLike | null, tableId: string, vis: Record<string, boolean>) {
  try { storage?.setItem(storageKey(tableId), JSON.stringify(vis)); } catch { /* quota/private mode */ }
}

/** Stable sort: nulls last, numbers numerically, strings with locale compare; ties keep input order. */
export function stableSort<T>(rows: T[], get: (r: T) => string | number | null | undefined, desc: boolean): T[] {
  const dir = desc ? -1 : 1;
  return rows
    .map((r, i) => ({ r, i, v: get(r) }))
    .sort((a, b) => {
      const an = a.v === null || a.v === undefined || a.v === "";
      const bn = b.v === null || b.v === undefined || b.v === "";
      if (an || bn) return an && bn ? a.i - b.i : an ? 1 : -1;
      const c = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), "en-IN", { numeric: true });
      return c !== 0 ? c * dir : a.i - b.i;
    })
    .map((x) => x.r);
}

export function useColumnVisibility(tableId: string, cols: Array<{ id: string; defaultVisible?: boolean }>) {
  const [vis, setVis] = useState<Record<string, boolean>>(() => resolveVisibility(cols, null));
  const key = cols.map((c) => c.id).join("|");
  useEffect(() => {
    setVis(loadVisibility(typeof window === "undefined" ? null : window.localStorage, tableId, cols));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, key]);
  const update = useCallback((next: Record<string, boolean>) => {
    const r = resolveVisibility(cols, next);
    setVis(r);
    saveVisibility(typeof window === "undefined" ? null : window.localStorage, tableId, r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, key]);
  return [vis, update] as const;
}

export function nextSort(cur: SortState, id: string): SortState {
  if (!cur || cur.id !== id) return { id, desc: true };
  return cur.desc ? { id, desc: false } : null;
}
