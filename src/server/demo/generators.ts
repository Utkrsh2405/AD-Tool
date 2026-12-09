import { cityTier } from "@/lib/india/pincode";
import type { Rng } from "./generators-core";
import { between, chance, dayList, dowFactor, festiveFactor, int, isFestiveDay, pick, round2, weighted } from "./generators-core";
import { randomPlace } from "./geo";
import type { GenProduct } from "./products";

export { mulberry32, DEMO_DAYS, istDay, dayList } from "./generators-core";
export { generateProducts, COLLECTIONS } from "./products";
export type { GenProduct, GenVariant } from "./products";

export interface GenLine {
  productIdx: number;
  variantIdx: number;
  title: string;
  sku: string;
  qty: number;
  price: number;
  discount: number;
  cogs: number;
}

export interface GenCustomer {
  idx: number;
  email: string;
  phone: string;
  city: string;
  state: string;
  pincode: string;
  ordersCount: number;
  totalSpent: number;
  firstOrderAt: Date;
  tags: string[];
}

export interface GenOrder {
  seq: number;
  name: string;
  day: string;
  dayIdx: number;
  createdAt: Date;
  customerIdx: number;
  isNewCustomer: boolean;
  paymentMode: "COD" | "PREPAID";
  gateway: string;
  state: string;
  city: string;
  pincode: string;
  tier: number | null;
  lines: GenLine[];
  grossSales: number;
  discounts: number;
  refunds: number;
  shipping: number;
  tax: number;
  codFee: number;
  totalPrice: number;
  netSales: number;
  rtoStatus: "NONE" | "IN_TRANSIT_RETURN" | "RTO_DELIVERED" | "CUSTOMER_RETURN";
  rtoMarkedAt: Date | null;
  /** Orders this many days old or more have a settled RTO outcome. */
  ageDays: number;
  cancelled: boolean;
  isTest: boolean;
  isDraft: boolean;
  financialStatus: string;
  fulfillmentStatus: string | null;
  note: string | null;
  tags: string[];
  discountCodes: string[];
  salesChannel: string;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null };
  refundAmounts: number[];
}

export interface UtmPool {
  facebook: string[];
  google: string[];
}

const TIER_COD: Record<number, number> = { 1: 0.45, 2: 0.58, 3: 0.72 };
const TIER_RTO: Record<number, number> = { 1: 0.17, 2: 0.22, 3: 0.3 };
export const PREPAID_RTO_RATE = 0.04;

const NOTES = ["Please deliver after 6pm", "Gift wrap please", "Call before delivery", "Leave with security guard", "Need invoice with GSTIN"];

function pickLines(r: Rng, products: GenProduct[], cum: number[], total: number, discountPct: number): GenLine[] {
  const nLines = chance(r, 0.68) ? 1 : chance(r, 0.75) ? 2 : 3;
  const lines: GenLine[] = [];
  for (let k = 0; k < nLines; k++) {
    const x = r() * total;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] >= x) hi = mid; else lo = mid + 1;
    }
    const p = products[lo];
    const vIdx = int(r, 0, p.variants.length - 1);
    const v = p.variants[vIdx];
    const qty = chance(r, 0.9) ? 1 : 2;
    lines.push({
      productIdx: p.idx, variantIdx: vIdx, title: `${p.title} - ${v.title}`, sku: v.sku, qty, price: v.price,
      discount: round2(v.price * qty * discountPct), cogs: v.cost,
    });
  }
  return lines;
}

/** Orders for the whole window, oldest first. Deterministic for a given rng state and day list. */
export function generateOrders(r: Rng, products: GenProduct[], today: string, utm: UtmPool, nDays = 90): { orders: GenOrder[]; customers: GenCustomer[] } {
  const days = dayList(today, nDays);
  const cum: number[] = [];
  let total = 0;
  for (const p of products) cum.push((total += p.weight));
  const customers: GenCustomer[] = [];
  const orders: GenOrder[] = [];
  let seq = 0;

  days.forEach((day, i) => {
    const trend = 0.92 + (i / (nDays - 1)) * 0.22;
    const isToday = i === nDays - 1;
    const base = 50 * dowFactor(day) * trend * festiveFactor(i, nDays) * between(r, 0.88, 1.12);
    const count = Math.round(isToday ? base * 0.45 : base);
    const festive = isFestiveDay(i, nDays);
    const ageDays = nDays - 1 - i;

    for (let k = 0; k < count; k++) {
      seq++;
      const retProb = 0.22 + (i / nDays) * 0.16;
      const returning = customers.length > 50 && chance(r, retProb);
      let cust: GenCustomer;
      if (returning) {
        cust = customers[int(r, 0, customers.length - 1)];
      } else {
        const place = randomPlace(r);
        const idx = customers.length;
        cust = {
          idx, email: `customer${idx + 1}@demo-mail.example`, phone: `+9198${String(10_000_000 + idx * 7919).slice(-8)}`,
          ...place, ordersCount: 0, totalSpent: 0, firstOrderAt: new Date(), tags: [],
        };
        customers.push(cust);
      }
      const tier = cityTier(cust.pincode);
      const isCod = chance(r, TIER_COD[tier ?? 2]);
      const paymentMode = isCod ? "COD" : "PREPAID";
      const gateway = isCod ? "cod" : weighted(r, [{ v: "razorpay", w: 50 }, { v: "gokwik", w: 30 }, { v: "cashfree", w: 20 }]);

      // Discount codes: welcome offer for first orders, festive sale code in the festive window.
      const codes: string[] = [];
      let pct = 0;
      if (festive && chance(r, 0.4)) { codes.push("FESTIVE20"); pct = 0.2; }
      else if (!returning && chance(r, 0.22)) { codes.push("WELCOME10"); pct = 0.1; }

      const lines = pickLines(r, products, cum, total, pct);
      const gross = lines.reduce((s, l) => s + l.price * l.qty, 0);
      const discounts = round2(lines.reduce((s, l) => s + l.discount, 0));
      const shipping = gross - discounts >= 999 ? 0 : 69;
      const codFee = isCod ? 50 : 0;

      // Order flags
      const roll = r();
      const isTest = roll < 0.006;
      const isDraft = !isTest && roll < 0.014;
      const cancelled = !isTest && !isDraft && roll < 0.03;
      const internal = !isTest && !isDraft && !cancelled && roll > 0.975;
      let note: string | null = null;
      if (isTest) note = "test order - ignore";
      else if (internal) note = "internal - staff purchase";
      else if (chance(r, 0.08)) note = pick(r, NOTES);
      const tags = [isCod ? "COD" : "Prepaid"];
      if (isTest) tags.push("test");
      if (!returning) tags.push("first-order");

      // RTO / returns: settled outcome only once the order is old enough.
      const rtoBound = !cancelled && chance(r, isCod ? TIER_RTO[tier ?? 2] : PREPAID_RTO_RATE);
      let rtoStatus: GenOrder["rtoStatus"] = "NONE";
      if (rtoBound && ageDays >= 10) rtoStatus = isCod || chance(r, 0.4) ? "RTO_DELIVERED" : "CUSTOMER_RETURN";
      else if (rtoBound && ageDays >= 4) rtoStatus = "IN_TRANSIT_RETURN";
      const hour = weighted(r, [{ v: 10, w: 2 }, { v: 12, w: 3 }, { v: 15, w: 3 }, { v: 19, w: 5 }, { v: 21, w: 6 }, { v: 23, w: 3 }, { v: 7, w: 1 }]);
      const createdAt = new Date(`${day}T${String(isToday ? Math.min(hour, 9) : hour).padStart(2, "0")}:${String(int(r, 0, 59)).padStart(2, "0")}:00+05:30`);

      const refundAmounts: number[] = [];
      let refunds = 0;
      if (rtoStatus === "CUSTOMER_RETURN") refundAmounts.push(round2(gross - discounts));
      else if (!cancelled && chance(r, 0.025) && ageDays > 3) refundAmounts.push(round2((gross - discounts) * between(r, 0.3, 0.6)));
      refunds = round2(refundAmounts.reduce((s, x) => s + x, 0));

      const net = round2(gross - discounts - refunds);
      const tax = round2(Math.max(0, gross - discounts) * 0.1);
      const src = weighted(r, [{ v: "facebook", w: 38 }, { v: "instagram", w: 10 }, { v: "google", w: 27 }, { v: "direct", w: 15 }, { v: "email", w: 6 }, { v: "whatsapp", w: 4 }]);
      const paid = src === "facebook" || src === "instagram" || src === "google";
      const camp = src === "google" ? pick(r, utm.google) : paid ? pick(r, utm.facebook) : null;

      cust.ordersCount++;
      cust.totalSpent = round2(cust.totalSpent + net);
      if (cust.ordersCount === 1) cust.firstOrderAt = createdAt;
      orders.push({
        seq, name: `#${1000 + seq}`, day, dayIdx: i, createdAt, customerIdx: cust.idx, isNewCustomer: !returning, paymentMode, gateway,
        state: cust.state, city: cust.city, pincode: cust.pincode, tier, lines, grossSales: round2(gross), discounts, refunds, shipping,
        tax, codFee, totalPrice: round2(gross - discounts + tax + shipping + codFee), netSales: net, rtoStatus,
        rtoMarkedAt: rtoStatus === "NONE" ? null : new Date(createdAt.getTime() + 6 * 86_400_000),
        ageDays, cancelled, isTest, isDraft,
        financialStatus: cancelled ? "voided" : isCod ? (rtoBound ? "pending" : "paid") : refunds > 0 ? "partially_refunded" : "paid",
        fulfillmentStatus: cancelled ? null : ageDays >= 1 ? "fulfilled" : "unfulfilled",
        note, tags, discountCodes: codes, salesChannel: isDraft ? "draft_orders" : chance(r, 0.04) ? "whatsapp" : "online_store",
        utm: { source: src === "direct" ? null : src, medium: paid ? (src === "google" ? "cpc" : "paid") : src === "direct" ? null : src === "email" ? "email" : "social", campaign: camp, content: camp ? `creative-${int(r, 1, 6)}` : null },
        refundAmounts,
      });
    }
  });
  for (const c of customers) if (c.ordersCount >= 3) c.tags.push("repeat-buyer");
  return { orders, customers };
}
