import type { ExclusionField, ExclusionOp } from "@prisma/client";
import { db } from "./db";
import { buildSafeRegex, safeTest } from "./safe-regex";

export interface ExcludableOrder {
  note?: string | null;
  tags: string[];
  salesChannel?: string | null;
  discountCodes: string[];
  paymentGateway?: string | null;
  paymentMode: string;
  isTest: boolean;
  isDraftOrigin: boolean;
  cancelledAt?: Date | null;
  skus: string[];
  customerTags: string[];
}

interface Rule {
  name: string;
  field: ExclusionField;
  op: ExclusionOp;
  value: string | null;
  re: RegExp | null;
}

function values(f: ExclusionField, o: ExcludableOrder): string[] {
  switch (f) {
    case "ORDER_NOTE": return o.note ? [o.note] : [];
    case "ORDER_TAG": return o.tags;
    case "SALES_CHANNEL": return o.salesChannel ? [o.salesChannel] : [];
    case "DISCOUNT_CODE": return o.discountCodes;
    case "PAYMENT_GATEWAY": return o.paymentGateway ? [o.paymentGateway] : [];
    case "PAYMENT_MODE": return [o.paymentMode];
    case "CUSTOMER_TAG": return o.customerTags;
    case "SKU": return o.skus;
    default: return [];
  }
}

function flag(f: ExclusionField, o: ExcludableOrder): boolean {
  return f === "IS_TEST" ? o.isTest : f === "IS_DRAFT" ? o.isDraftOrigin : f === "IS_CANCELLED" ? !!o.cancelledAt : false;
}

function matches(r: Rule, o: ExcludableOrder): boolean {
  if (r.field === "IS_TEST" || r.field === "IS_DRAFT" || r.field === "IS_CANCELLED") {
    // Boolean fields: IS_TRUE (or any op) means "exclude when flag is set".
    return flag(r.field, o);
  }
  const needle = (r.value ?? "").toLowerCase();
  if (r.op === "IS_TRUE") return values(r.field, o).length > 0;
  return values(r.field, o).some((v) => {
    const s = v.toLowerCase();
    switch (r.op) {
      case "CONTAINS": return needle !== "" && s.includes(needle);
      case "EQUALS": return s === needle;
      case "STARTS_WITH": return needle !== "" && s.startsWith(needle);
      case "REGEX": return !!r.re && safeTest(r.re, v);
      default: return false;
    }
  });
}

/** Loads enabled global rules once; returns a pure evaluator for a batch of orders. */
export async function loadExclusionEvaluator(orgId: string) {
  const rows = await db.exclusionRule.findMany({ where: { orgId, isEnabled: true, isGlobal: true } });
  const rules: Rule[] = rows.map((r) => {
    let re: RegExp | null = null;
    if (r.op === "REGEX" && r.value) {
      const built = buildSafeRegex(r.value);
      re = built.ok ? built.re : null; // invalid/unsafe user regex: rule never matches
    }
    return { name: r.name, field: r.field, op: r.op, value: r.value, re };
  });
  return (o: ExcludableOrder): { excluded: boolean; reason?: string } => {
    for (const r of rules) if (matches(r, o)) return { excluded: true, reason: r.name };
    return { excluded: false };
  };
}
