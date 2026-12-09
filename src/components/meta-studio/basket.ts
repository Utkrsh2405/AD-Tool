"use client";
import type { PickType } from "./targeting-picker";

export interface BasketItem { id: string; name: string; type: PickType; geoType?: string; size?: number }
const KEY = "adpilot.metaStudio.targetingBasket";

export function readBasket(): BasketItem[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.slice(0, 100) : [];
  } catch { return []; }
}
export function writeBasket(items: BasketItem[]) {
  try { window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, 100))); } catch { /* storage may be blocked */ }
}
export function clearBasket() {
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}
