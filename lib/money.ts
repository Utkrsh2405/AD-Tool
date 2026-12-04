/** Number of minor units per major unit (100 for USD, 1 for JPY), used by APIs that take budgets in minor units. */
export function minorUnitFactor(currency: string) {
  try {
    const digits = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
    return 10 ** digits;
  } catch {
    return 100;
  }
}

export function toMinorUnits(amount: number, currency: string) {
  return Math.round(amount * minorUnitFactor(currency));
}

export function fromMinorUnits(amount: number, currency: string) {
  return amount / minorUnitFactor(currency);
}

export function toMicros(amount: number) {
  return Math.round(amount * 1_000_000);
}
