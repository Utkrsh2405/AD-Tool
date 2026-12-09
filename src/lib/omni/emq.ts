/** Pure helpers: which customer details a store could send with each purchase, and tips to improve Meta match quality. */

export interface EmqInput {
  /** Orders in the period that belong to a known customer record. */
  orders: number;
  /** Orders whose customer has a (hashed) email on file. */
  withEmail: number;
  withPhone: number;
  /** Orders with a customer id we could send as external id. */
  withExternalId: number;
  /** Whether the browser pixel (which supplies fbp/fbc cookies) is known to be installed. */
  pixelKnown: boolean;
}

export type EmqParam = "email" | "phone" | "externalId" | "fbp_fbc";
export type EmqTip = { param: EmqParam; label: string; coveragePct: number | null; level: "good" | "ok" | "low" | "unknown"; tip: string };

const pct = (n: number, d: number) => (d > 0 ? Math.round((Math.min(n, d) / d) * 1000) / 10 : 0);
const levelOf = (p: number): EmqTip["level"] => (p >= 80 ? "good" : p >= 50 ? "ok" : "low");

/** Ordered most useful first. Coverage is what the store could send, not a score measured by Meta. */
export function generateEmqTips(i: EmqInput): EmqTip[] {
  if (i.orders <= 0) {
    return [
      { param: "email", label: "Email address", coveragePct: null, level: "unknown", tip: "Send the buyer's email with every purchase. It is the strongest way for Meta to recognise a person." },
      { param: "phone", label: "Phone number", coveragePct: null, level: "unknown", tip: "Phone numbers are common in India and help when an email is missing. Send them with the country code (91)." },
      { param: "fbp_fbc", label: "Browser cookies (fbp, fbc)", coveragePct: null, level: "unknown", tip: "These come from the Meta pixel on your store. Keep the pixel installed so they can travel with each event." },
      { param: "externalId", label: "Your customer ID", coveragePct: null, level: "unknown", tip: "A steady customer ID from your store helps Meta join repeat visits." },
    ];
  }
  const email = pct(i.withEmail, i.orders);
  const phone = pct(i.withPhone, i.orders);
  const ext = pct(i.withExternalId, i.orders);
  const tips: EmqTip[] = [
    { param: "email", label: "Email address", coveragePct: email, level: levelOf(email),
      tip: email >= 80 ? "Most orders carry an email. Keep sending it, hashed, with every purchase." : "Many orders have no email on file. Make email required at checkout so more purchases can be matched." },
    { param: "phone", label: "Phone number", coveragePct: phone, level: levelOf(phone),
      tip: phone >= 80 ? "Phone numbers are well covered. Send them hashed and with the country code." : "Phone numbers are missing on many orders. Ask for a phone at checkout; it is often the only detail on COD orders." },
    { param: "fbp_fbc", label: "Browser cookies (fbp, fbc)", coveragePct: null, level: "unknown",
      tip: i.pixelKnown ? "Pass the fbp and fbc cookies from the browser with each server event. We cannot measure how often they are present yet." : "No pixel is linked to your ad account. Install the Meta pixel so fbp and fbc can be captured." },
    { param: "externalId", label: "Your customer ID", coveragePct: ext, level: levelOf(ext),
      tip: ext >= 80 ? "Customer IDs are available. Send them (hashed) so repeat buyers link up." : "Some orders are guest checkouts without a customer ID. Encourage account creation or pass a stable visitor ID." },
  ];
  const rank = { low: 0, ok: 1, unknown: 2, good: 3 } as const;
  const base: Record<EmqParam, number> = { email: 0, phone: 1, fbp_fbc: 2, externalId: 3 };
  return tips.sort((a, b) => rank[a.level] - rank[b.level] || base[a.param] - base[b.param]);
}

/** How many of the four detail types are reliably available (coverage 50%+). Unknown ones are not counted. */
export function readyParamCount(tips: EmqTip[]): number {
  return tips.filter((t) => t.coveragePct !== null && t.coveragePct >= 50).length;
}
