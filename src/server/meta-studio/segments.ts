import type { Prisma } from "@prisma/client";
import type { CustomerListRow, MetaCustomerSchemaKey } from "@/lib/studio/meta-contract";
import type { SegmentFilters } from "./types";

/** Prisma filter for "customers like this" inside one organisation. Pure. */
export function buildSegmentWhere(orgId: string, f: SegmentFilters, now = new Date()): Prisma.CustomerWhereInput {
  const and: Prisma.CustomerWhereInput[] = [{ store: { orgId } }];
  if (f.repeatBuyers) and.push({ ordersCount: { gte: 2 } });
  if (f.minSpentInr && f.minSpentInr > 0) and.push({ totalSpent: { gte: f.minSpentInr } });
  if (f.states?.length) and.push({ state: { in: f.states } });
  const orderCond: Prisma.OrderWhereInput = { isExcluded: false, cancelledAt: null };
  let needOrder = false;
  if (f.payment === "COD") { orderCond.paymentMode = { in: ["COD", "PARTIAL_COD"] }; needOrder = true; }
  if (f.payment === "PREPAID") { orderCond.paymentMode = "PREPAID"; needOrder = true; }
  if (f.lastOrderDays && f.lastOrderDays > 0) { orderCond.createdAt = { gte: new Date(now.getTime() - f.lastOrderDays * 86_400_000) }; needOrder = true; }
  if (needOrder) and.push({ orders: { some: orderCond } });
  return { AND: and };
}

export function describeSegment(f: SegmentFilters): string[] {
  const out: string[] = [];
  if (f.repeatBuyers) out.push("bought 2 or more times");
  if (f.minSpentInr) out.push(`spent at least ₹${f.minSpentInr.toLocaleString("en-IN")}`);
  if (f.payment === "COD") out.push("paid by cash on delivery");
  if (f.payment === "PREPAID") out.push("paid online");
  if (f.states?.length) out.push(`live in ${f.states.join(", ")}`);
  if (f.lastOrderDays) out.push(`ordered in the last ${f.lastOrderDays} days`);
  return out.length ? out : ["all customers"];
}

// ---- Raw row checks (counts only; values are never stored or logged) ----
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function normalisePhoneIN(raw: string | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return d;
  if (d.length === 11 && d.startsWith("0") && /^[6-9]/.test(d.slice(1))) return `91${d.slice(1)}`;
  return null;
}
export function rowIsUsable(r: CustomerListRow): boolean {
  return EMAIL.test((r.EMAIL ?? "").trim()) || normalisePhoneIN(r.PHONE) !== null;
}
export function countUsable(rows: CustomerListRow[]): { total: number; usable: number } {
  let usable = 0;
  for (const r of rows) if (rowIsUsable(r)) usable++;
  return { total: rows.length, usable };
}
export const SCHEMA_KEYS: MetaCustomerSchemaKey[] = ["EMAIL", "PHONE", "FN", "LN", "CT", "ST", "ZIP", "COUNTRY", "GEN", "DOBY", "DOBM", "DOBD", "EXTERN_ID", "MADID"];

/** Guess which CSV column feeds which Meta field from common header names. */
export function guessColumnMap(headers: string[]): Partial<Record<MetaCustomerSchemaKey, string>> {
  const rules: [MetaCustomerSchemaKey, RegExp][] = [
    ["EMAIL", /e-?mail/i], ["PHONE", /phone|mobile|contact|whatsapp/i], ["FN", /first.?name|fname|^name$/i], ["LN", /last.?name|lname|surname/i],
    ["CT", /^city|town/i], ["ST", /state|province/i], ["ZIP", /zip|pin.?code|postal/i], ["COUNTRY", /country/i], ["GEN", /gender|sex/i], ["EXTERN_ID", /customer.?id|extern/i],
  ];
  const map: Partial<Record<MetaCustomerSchemaKey, string>> = {};
  for (const h of headers) for (const [k, re] of rules) if (!map[k] && re.test(h.trim())) { map[k] = h; break; }
  return map;
}
