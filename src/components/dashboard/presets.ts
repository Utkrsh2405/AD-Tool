/** Pure date helpers for the Overview filters (safe for client + server). Days are YYYY-MM-DD in the org timezone. */
export type PresetKey = "today" | "yesterday" | "7d" | "30d" | "mtd" | "last_month" | "qtd" | "fy";

export const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "mtd", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "qtd", label: "This quarter" },
  { key: "fy", label: "This FY" },
];

export function todayIn(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(day: string, n: number): string {
  const d = toDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

/** Resolves a preset to an inclusive range. 7d/30d are the last N complete days ending yesterday. FY is Apr-Mar (India). */
export function presetRange(key: PresetKey, tz: string): { from: string; to: string } {
  const today = todayIn(tz);
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (key) {
    case "today": return { from: today, to: today };
    case "yesterday": { const d = addDays(today, -1); return { from: d, to: d }; }
    case "7d": return { from: addDays(today, -7), to: addDays(today, -1) };
    case "30d": return { from: addDays(today, -30), to: addDays(today, -1) };
    case "mtd": return { from: `${y}-${pad(m)}-01`, to: today };
    case "last_month": {
      const first = new Date(Date.UTC(y, m - 2, 1));
      const last = new Date(Date.UTC(y, m - 1, 0));
      return { from: toDay(first), to: toDay(last) };
    }
    case "qtd": {
      const qm = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: `${y}-${pad(qm)}-01`, to: today };
    }
    case "fy": return { from: `${m >= 4 ? y : y - 1}-04-01`, to: today };
  }
}

/** Which preset (if any) matches the current range. */
export function activePreset(from: string, to: string, tz: string): PresetKey | null {
  for (const p of PRESETS) {
    const r = presetRange(p.key, tz);
    if (r.from === from && r.to === to) return p.key;
  }
  return null;
}

export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(toDate(day));
}
export function formatRange(r: { from: string; to: string }): string {
  return r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} to ${formatDay(r.to)}`;
}
