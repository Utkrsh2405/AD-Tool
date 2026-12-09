import type { CampaignDraftSpec } from "@/lib/campaigns/types";
import { validateMetaAdvanced } from "@/lib/studio/validate-meta";
import { validateGoogleAdvanced } from "@/lib/studio/validate-google";

/** Meta may spend up to 25% over a day's budget; Google up to 2x (monthly cap 30.4x daily). */
export const META_DAILY_OVERDELIVERY = 1.25;
export const GOOGLE_DAILY_OVERDELIVERY = 2;
const DAY_MS = 86_400_000;

export interface WorstCase {
  /** Worst-case spend for ONE day across platforms, including platform over-delivery. */
  perDay: number;
  /** Worst-case spend over the whole run; null when any part has no end date. */
  total: number | null;
  days: number | null;
  /** Budgets as typed, before over-delivery. */
  nominalPerDay: number;
  note: string;
}

function daysBetween(startMs: number, endMs: number): number {
  return Math.max(1, Math.ceil((endMs - startMs) / DAY_MS));
}

/** Pure. `nowIso` only matters when a start date is missing (starts immediately). */
export function estimateWorstCase(spec: CampaignDraftSpec, nowIso?: string): WorstCase {
  const now = nowIso ? Date.parse(nowIso) : Date.now();
  let nominal = 0;
  let perDay = 0;
  let total: number | null = 0;
  let maxDays: number | null = 0;
  const notes: string[] = [];

  const m = spec.meta;
  if (m) {
    const start = m.startTime ? Date.parse(m.startTime) : now;
    const end = m.endTime ? Date.parse(m.endTime) : undefined;
    const days = end !== undefined ? daysBetween(start, end) : null;
    if (m.budget.type === "LIFETIME") {
      // Meta never exceeds a lifetime budget.
      nominal += days ? m.budget.amount / days : m.budget.amount;
      perDay += (days ? m.budget.amount / days : m.budget.amount) * META_DAILY_OVERDELIVERY;
      if (total !== null) total += m.budget.amount;
      maxDays = days === null || maxDays === null ? null : Math.max(maxDays, days);
    } else {
      nominal += m.budget.amount;
      perDay += m.budget.amount * META_DAILY_OVERDELIVERY;
      if (days === null || total === null) total = null;
      else total += m.budget.amount * META_DAILY_OVERDELIVERY * days;
      maxDays = days === null || maxDays === null ? null : Math.max(maxDays, days);
    }
    if (m.budget.level === "ABO") notes.push("Meta budget is counted once; with separate ad set budgets each ad set spends its own amount.");
  }

  const g = spec.google;
  if (g) {
    const start = g.startDate ? Date.parse(`${g.startDate}T00:00:00+05:30`) : now;
    const end = g.endDate ? Date.parse(`${g.endDate}T23:59:59+05:30`) : undefined;
    const days = end !== undefined ? daysBetween(start, end) : null;
    nominal += g.budgetDaily;
    perDay += g.budgetDaily * GOOGLE_DAILY_OVERDELIVERY;
    if (days === null || total === null) total = null;
    else total += g.budgetDaily * Math.min(GOOGLE_DAILY_OVERDELIVERY * days, Math.ceil(days / 30.4) * 30.4);
    maxDays = days === null || maxDays === null ? null : Math.max(maxDays, days);
  }

  notes.push("Meta can spend up to 25% more than the daily budget on a day, and Google up to 2x, but never more than the monthly limit.");
  if (total === null) notes.unshift("No end date, so this is the worst case for one day. It keeps spending daily until you pause it.");
  return {
    perDay: Math.ceil(perDay),
    total: total === null ? null : Math.ceil(total),
    days: maxDays,
    nominalPerDay: Math.round(nominal),
    note: notes.join(" "),
  };
}

/** The single rupee figure the user must confirm before publishing. */
export function worstCaseAmount(spec: CampaignDraftSpec, nowIso?: string): number {
  const w = estimateWorstCase(spec, nowIso);
  return w.total ?? w.perDay;
}

/** Problems in the optional Ad Studio fields. Only runs the checks for advanced fields that are present. */
export function validateAdvancedSpec(spec: CampaignDraftSpec): string[] {
  const out: string[] = [];
  const m = spec.meta;
  if (m?.advanced) out.push(...validateMetaAdvanced(m));
  const g = spec.google;
  if (g && (g.searchAdvanced || g.pmaxAdvanced || g.shoppingAdvanced)) out.push(...validateGoogleAdvanced(g));
  return out;
}
