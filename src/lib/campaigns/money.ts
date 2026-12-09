/**
 * Explicit budget unit conversions. All app-level money is INR rupees.
 * Meta wants minor units (paise): rupees * 100. Google wants micros: rupees * 1_000_000.
 * Both throw on NaN / Infinity / negative so a bad number can never become a huge budget.
 */
function assertMoney(rupees: number): void {
  if (typeof rupees !== "number" || !Number.isFinite(rupees) || rupees < 0) {
    throw new Error(`Invalid rupee amount: ${String(rupees)}`);
  }
}

export function toMetaMinor(rupees: number): number {
  assertMoney(rupees);
  return Math.round(rupees * 100);
}

export function toMicros(rupees: number): number {
  assertMoney(rupees);
  return Math.round(rupees * 1e6);
}

/** Inverse helpers for reading platform values back into rupees. */
export function fromMetaMinor(minor: number | string): number {
  return Number(minor) / 100;
}

export function fromMicros(micros: number | string): number {
  return Number(micros) / 1e6;
}
