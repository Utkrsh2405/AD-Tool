import { formatInr } from "@/lib/format";

/**
 * Report currency = DISPLAY conversion only.
 * Everything stored in the database (spend, revenue, targets, rules) stays in INR. We never write converted
 * numbers back. The rate is typed in by a person with a date; there are no live FX calls anywhere.
 */
export const DISPLAY_CURRENCIES = ["INR", "USD", "AED", "GBP", "EUR"] as const;
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

export const CURRENCY_LABEL: Record<DisplayCurrency, string> = {
  INR: "Indian rupee (INR)",
  USD: "US dollar (USD)",
  AED: "UAE dirham (AED)",
  GBP: "British pound (GBP)",
  EUR: "Euro (EUR)",
};

export interface ReportCurrencyConfig {
  currency: DisplayCurrency;
  /** How many rupees one unit of `currency` is worth, e.g. USD 84.5. Ignored for INR. */
  inrPerUnit: number | null;
  /** YYYY-MM-DD the rate was typed from. */
  rateDate: string | null;
}

export const DEFAULT_REPORT_CURRENCY: ReportCurrencyConfig = { currency: "INR", inrPerUnit: null, rateDate: null };

export const RATE_STALE_DAYS = 30;

export function isDisplayCurrency(v: unknown): v is DisplayCurrency {
  return typeof v === "string" && (DISPLAY_CURRENCIES as readonly string[]).includes(v);
}

/** Returns an error message (plain English) or null when the config can be saved. */
export function validateReportCurrency(c: ReportCurrencyConfig, today: string): string | null {
  if (!isDisplayCurrency(c.currency)) return "Pick one of the listed currencies.";
  if (c.currency === "INR") return null;
  if (c.inrPerUnit === null || !Number.isFinite(c.inrPerUnit) || c.inrPerUnit < 0.01 || c.inrPerUnit > 100000) {
    return `Enter how many rupees 1 ${c.currency} is worth (for example 84.50).`;
  }
  if (!c.rateDate || !/^\d{4}-\d{2}-\d{2}$/.test(c.rateDate) || Number.isNaN(Date.parse(c.rateDate))) return "Enter the date this rate is from.";
  if (c.rateDate > today) return "The rate date cannot be in the future.";
  return null;
}

/** Active only when a non-INR currency has a usable rate; otherwise everything shows in INR. */
export function isConverting(c: ReportCurrencyConfig): boolean {
  return c.currency !== "INR" && !!c.inrPerUnit && c.inrPerUnit > 0;
}

export function convertFromInr(amountInr: number, c: ReportCurrencyConfig): number {
  return isConverting(c) ? amountInr / (c.inrPerUnit as number) : amountInr;
}

export function rateAgeDays(c: ReportCurrencyConfig, today: string): number | null {
  if (!c.rateDate) return null;
  const d = (Date.parse(today) - Date.parse(c.rateDate)) / 86_400_000;
  return Number.isFinite(d) ? Math.max(0, Math.round(d)) : null;
}

export function isRateStale(c: ReportCurrencyConfig, today: string): boolean {
  if (!isConverting(c)) return false;
  const a = rateAgeDays(c, today);
  return a !== null && a > RATE_STALE_DAYS;
}

const LOCALE: Record<DisplayCurrency, string> = { INR: "en-IN", USD: "en-US", AED: "en-AE", GBP: "en-GB", EUR: "en-IE" };

/**
 * Formatter wrapper other code can adopt: pass the stored INR amount, get a display string in the report currency.
 * With INR (or no usable rate) it is exactly formatInr.
 */
export function formatMoney(amountInr: number, c: ReportCurrencyConfig, opts: { compact?: boolean } = {}): string {
  if (!isConverting(c)) return formatInr(amountInr, opts);
  const v = convertFromInr(amountInr, c);
  return new Intl.NumberFormat(LOCALE[c.currency], {
    style: "currency",
    currency: c.currency,
    notation: opts.compact ? "compact" : "standard",
    maximumFractionDigits: opts.compact ? 1 : Math.abs(v) >= 100 ? 0 : 2,
  }).format(v);
}

/** One plain sentence for report footers, so a converted number is never mistaken for a stored one. */
export function currencyNote(c: ReportCurrencyConfig): string | null {
  if (!isConverting(c)) return null;
  return `Shown in ${c.currency} at 1 ${c.currency} = ₹${c.inrPerUnit}${c.rateDate ? ` (rate entered for ${c.rateDate})` : ""}. Your data is stored in rupees; this is a display conversion only.`;
}
