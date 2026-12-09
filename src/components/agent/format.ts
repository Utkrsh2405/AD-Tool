import { formatInr } from "@/lib/format";
import type { EvidenceFact } from "@/server/agent/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" -> "5 Dec". Anything else is returned unchanged. */
export function shortDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ""}` : iso;
}

export function factText(f: EvidenceFact): string {
  switch (f.unit) {
    case "inr": return formatInr(f.value);
    case "x": return `${Math.round(f.value * 100) / 100}x`;
    case "pct": return `${Math.round(f.value * 100) / 100}%`;
    case "days": return `${f.value} ${f.value === 1 ? "day" : "days"}`;
    default: return new Intl.NumberFormat("en-IN").format(f.value);
  }
}

export const KIND_LABEL: Record<string, string> = {
  PAUSE: "Pause",
  BUDGET_SHIFT: "Budget",
  PRODUCT_EXCLUDE: "Product",
  CREATIVE_SWAP: "Creative",
  FREQUENCY: "Frequency",
};

export function windowText(w: { from: string; to: string }): string {
  return w.from === w.to ? shortDate(w.to) : `${shortDate(w.from)} to ${shortDate(w.to)}`;
}

/** Stored text uses "Rs 4,500" (the database may not hold the rupee sign); show it as the rupee sign. */
export function showRupee(s: string): string {
  return s.replace(/Rs\.? ?(?=\d)/g, "₹");
}
