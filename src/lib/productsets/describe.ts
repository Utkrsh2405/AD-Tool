import { formatInr, formatNumberIndian } from "../format";
import { isGroup, type Group, type Rule, type RuleTree } from "./types";

const money = (n: number) => formatInr(n, { compact: Math.abs(n) >= 1e5 });
const num = (n: number) => formatNumberIndian(n, 2);
const q = (v: unknown) => `"${String(v)}"`;
const list = (v: Rule["value"]) => {
  const a = (Array.isArray(v) ? v : [v]).map(q);
  return a.length > 1 ? `${a.slice(0, -1).join(", ")} or ${a[a.length - 1]}` : (a[0] ?? "");
};

interface Phr { gt: string; ge: string; lt: string; le: string; eq: string; ne: string }
const pick = (cmp: string, p: Phr): string => ({ ">": p.gt, ">=": p.ge, "<": p.lt, "<=": p.le, "=": p.eq, "!=": p.ne } as Record<string, string>)[cmp] ?? "";

function describeRule(r: Rule): string {
  const v = Array.isArray(r.value) ? r.value[0] : r.value;
  const n = Number(v);
  switch (r.field) {
    case "in_stock_pct": {
      const p = `${num(n)}%`;
      return pick(r.cmp, { gt: `in stock in over ${p} of sizes`, ge: `in stock (${p}+ of sizes)`, lt: `in stock in under ${p} of sizes`, le: `in stock in ${p} or fewer of sizes`, eq: `in stock in exactly ${p} of sizes`, ne: `not in stock in exactly ${p} of sizes` });
    }
    case "price":
      return pick(r.cmp, { gt: `priced above ${money(n)}`, ge: `priced ${money(n)} or more`, lt: `priced below ${money(n)}`, le: `priced ${money(n)} or less`, eq: `priced at ${money(n)}`, ne: `not priced at ${money(n)}` });
    case "compare_at_price":
      return pick(r.cmp, { gt: `with a compare-at price above ${money(n)}`, ge: `with a compare-at price of ${money(n)} or more`, lt: `with a compare-at price below ${money(n)}`, le: `with a compare-at price of ${money(n)} or less`, eq: `with a compare-at price of ${money(n)}`, ne: `without a compare-at price of ${money(n)}` });
    case "discount_pct":
      return pick(r.cmp, { gt: `discounted by more than ${num(n)}%`, ge: `discounted by ${num(n)}% or more`, lt: `discounted by less than ${num(n)}%`, le: `discounted by ${num(n)}% or less`, eq: `discounted by exactly ${num(n)}%`, ne: `not discounted by exactly ${num(n)}%` });
    case "total_inventory":
      return pick(r.cmp, { gt: `with more than ${num(n)} units in stock`, ge: `with ${num(n)} or more units in stock`, lt: `with fewer than ${num(n)} units in stock`, le: `with ${num(n)} or fewer units in stock`, eq: `with exactly ${num(n)} units in stock`, ne: `without exactly ${num(n)} units in stock` });
    case "units_7d":
    case "units_30d": {
      const w = r.field === "units_7d" ? "7" : "30";
      return pick(r.cmp, { gt: `selling more than ${num(n)} units in ${w} days`, ge: `selling ${num(n)} or more units in ${w} days`, lt: `selling fewer than ${num(n)} units in ${w} days`, le: `selling ${num(n)} or fewer units in ${w} days`, eq: `selling exactly ${num(n)} units in ${w} days`, ne: `not selling exactly ${num(n)} units in ${w} days` });
    }
    case "tag":
      return r.cmp === "has" ? `tagged ${q(v)}` : r.cmp === "not_has" ? `not tagged ${q(v)}` : r.cmp === "in" ? `tagged ${list(r.value)}` : `not tagged ${list(r.value)}`;
    case "collection":
      return r.cmp === "has" ? `in ${q(v)}` : r.cmp === "not_has" ? `not in ${q(v)}` : r.cmp === "in" ? `in ${list(r.value)}` : `not in ${list(r.value)}`;
    case "sku":
      return r.cmp === "has" ? `with SKU ${q(v)}` : r.cmp === "not_has" ? `without SKU ${q(v)}` : r.cmp === "in" ? `with SKU ${list(r.value)}` : `without SKU ${list(r.value)}`;
    case "has_image":
      return (r.cmp === "=") === (v === true || v === "true") ? "with an image" : "without an image";
    default: {
      const label = ({ title: "titled", product_type: "of type", vendor: "from vendor", status: "with status" } as Record<string, string>)[r.field] ?? r.field;
      const multi = r.cmp === "in" || r.cmp === "not_in";
      const neg = r.cmp === "!=" || r.cmp === "not_contains" || r.cmp === "not_in" ? "not " : "";
      if (r.cmp === "contains" || r.cmp === "not_contains") {
        return `${neg}with ${r.field === "title" ? "a title" : r.field.replace("_", " ")} containing ${q(v)}`;
      }
      return `${neg}${label} ${multi ? list(r.value) : q(v)}`;
    }
  }
}

function joinAnd(p: string[]): string {
  return p.length <= 1 ? (p[0] ?? "") : `${p.slice(0, -1).join(", ")} and ${p[p.length - 1]}`;
}

function describeGroup(g: Group, nested: boolean): string {
  const parts = g.rules.map((r) => (isGroup(r) ? describeGroup(r, true) : describeRule(r)));
  const s = g.op === "OR" ? parts.join(" or ") : joinAnd(parts);
  return nested ? `(${s})` : s;
}

export function describeTree(tree: RuleTree): string {
  if (!tree.rules?.length) return "All products";
  return `Products that are ${describeGroup(tree, false)}`;
}
