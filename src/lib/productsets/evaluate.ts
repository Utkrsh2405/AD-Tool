import { fieldMeta } from "./fields";
import { MAX_DEPTH, isGroup, type Cmp, type Group, type ProductFacts, type Rule, type RuleTree } from "./types";

export function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") return Number(v.replace(/,/g, ""));
  return NaN;
}

export function toBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "true" || s === "yes") return true;
    if (s === "false" || s === "no") return false;
  }
  return null;
}

const norm = (v: unknown): string => String(v ?? "").trim().toLowerCase();
const asArray = (v: Rule["value"]): (string | number)[] => (Array.isArray(v) ? v : [v as string | number]);

export function discountPct(f: ProductFacts): number {
  if (f.discountPct !== undefined) return f.discountPct;
  const c = f.compareAtMax;
  if (c == null || !(c > f.maxPrice) || c <= 0) return 0;
  return ((c - f.maxPrice) / c) * 100;
}

function numberFact(field: string, f: ProductFacts): number {
  switch (field) {
    case "in_stock_pct": return f.inStockPct;
    case "total_inventory": return f.totalInventory;
    case "price": return f.minPrice; // cheapest variant
    case "compare_at_price": return f.compareAtMax ?? NaN; // no compare-at price: never matches
    case "discount_pct": return discountPct(f);
    case "units_7d": return f.units7d;
    case "units_30d": return f.units30d;
    default: return NaN;
  }
}

function cmpNum(a: number, cmp: Cmp, b: number): boolean {
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  switch (cmp) {
    case "=": return Math.abs(a - b) < 1e-9;
    case "!=": return Math.abs(a - b) >= 1e-9;
    case ">": return a > b;
    case ">=": return a >= b - 1e-9;
    case "<": return a < b;
    case "<=": return a <= b + 1e-9;
    default: return false;
  }
}

function cmpText(a: string, cmp: Cmp, value: Rule["value"]): boolean {
  const vals = asArray(value).map(norm);
  const one = vals[0] ?? "";
  switch (cmp) {
    case "=": return a === one;
    case "!=": return a !== one;
    case "contains": return one !== "" && a.includes(one);
    case "not_contains": return one === "" || !a.includes(one);
    case "in": return vals.includes(a);
    case "not_in": return !vals.includes(a);
    default: return false;
  }
}

function cmpList(list: string[], cmp: Cmp, value: Rule["value"]): boolean {
  const have = new Set(list.map(norm));
  const vals = asArray(value).map(norm);
  switch (cmp) {
    case "has": return have.has(vals[0] ?? "");
    case "not_has": return !have.has(vals[0] ?? "");
    case "in": return vals.some((v) => have.has(v));
    case "not_in": return !vals.some((v) => have.has(v));
    default: return false;
  }
}

export function evaluateRule(r: Rule, f: ProductFacts): boolean {
  const meta = fieldMeta(r.field);
  if (!meta || !meta.cmps.includes(r.cmp)) return false;
  switch (meta.kind) {
    case "number":
      return cmpNum(numberFact(r.field, f), r.cmp, toNumber(Array.isArray(r.value) ? r.value[0] : r.value));
    case "bool": {
      const want = toBool(r.value);
      if (want === null) return false;
      return r.cmp === "=" ? f.hasImage === want : f.hasImage !== want;
    }
    case "list": {
      const list = r.field === "tag" ? f.tags : r.field === "collection" ? f.collections : f.skus;
      return cmpList(list, r.cmp, r.value);
    }
    case "text": {
      const raw = r.field === "title" ? f.title : r.field === "product_type" ? f.productType : r.field === "vendor" ? f.vendor : f.status;
      return cmpText(norm(raw), r.cmp, r.value);
    }
  }
}

function evalGroup(g: Group, f: ProductFacts, depth: number): boolean {
  if (depth > MAX_DEPTH || !Array.isArray(g.rules) || g.rules.length === 0) return false;
  const run = (n: Rule | Group): boolean => (isGroup(n) ? evalGroup(n, f, depth + 1) : evaluateRule(n, f));
  return g.op === "OR" ? g.rules.some(run) : g.rules.every(run);
}

/** Total: never throws; malformed input simply does not match. */
export function evaluateTree(tree: RuleTree, f: ProductFacts): boolean {
  try {
    return evalGroup(tree, f, 1);
  } catch {
    return false;
  }
}
