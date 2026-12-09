/** Condition trees over feed rows (filters + attribute rules). Pure; no eval. */
import { buildSafeRegex, safeTest } from "@/server/safe-regex";

export type Cmp =
  | "equals" | "not_equals" | "contains" | "not_contains" | "starts_with" | "ends_with"
  | "is_empty" | "not_empty" | "gt" | "gte" | "lt" | "lte" | "in" | "matches";

export interface Cond { field: string; cmp: Cmp; value?: string }
export interface CondGroup { op: "AND" | "OR"; rules: (Cond | CondGroup)[] }

export const CMP_LABELS: Record<Cmp, string> = {
  equals: "is", not_equals: "is not", contains: "contains", not_contains: "does not contain",
  starts_with: "starts with", ends_with: "ends with", is_empty: "is empty", not_empty: "is not empty",
  gt: "is more than", gte: "is at least", lt: "is less than", lte: "is at most", in: "is one of (comma list)", matches: "matches pattern",
};
export const NO_VALUE_CMPS: Cmp[] = ["is_empty", "not_empty"];

const MAX_DEPTH = 3;
const MAX_NODES = 40;
const CMPS = new Set<string>(Object.keys(CMP_LABELS));
export const isGroup = (n: Cond | CondGroup): n is CondGroup => (n as CondGroup).rules !== undefined;

export function emptyGroup(): CondGroup { return { op: "AND", rules: [] }; }

export function validateCondition(t: unknown): { ok: true; tree: CondGroup } | { ok: false; error: string } {
  let count = 0;
  const walk = (n: unknown, depth: number): string | null => {
    if (!n || typeof n !== "object") return "Invalid condition.";
    if (++count > MAX_NODES) return `Use at most ${MAX_NODES} conditions.`;
    const o = n as Record<string, unknown>;
    if (Array.isArray(o.rules)) {
      if (depth > MAX_DEPTH) return "Conditions are nested too deeply.";
      if (o.op !== "AND" && o.op !== "OR") return "Each group must be AND or OR.";
      for (const c of o.rules) { const e = walk(c, depth + 1); if (e) return e; }
      return null;
    }
    if (typeof o.field !== "string" || !o.field.trim() || o.field.length > 80) return "Pick a field for each condition.";
    if (typeof o.cmp !== "string" || !CMPS.has(o.cmp)) return "Pick how to compare each condition.";
    if (o.value !== undefined && (typeof o.value !== "string" || o.value.length > 300)) return "A condition value is too long.";
    if (o.cmp === "matches") {
      const r = buildSafeRegex(String(o.value ?? ""));
      if (!r.ok) return r.error;
    }
    return null;
  };
  const err = walk(t, 0);
  if (err) return { ok: false, error: err };
  if (!Array.isArray((t as CondGroup).rules)) return { ok: false, error: "A condition group is required." };
  return { ok: true, tree: t as CondGroup };
}

const num = (s: string): number | null => {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(s.replace(/\s/g, ""));
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

export function evalCond(c: Cond, row: Record<string, string>): boolean {
  const raw = (row[c.field] ?? "").toString();
  const v = raw.trim().toLowerCase();
  const want = (c.value ?? "").trim().toLowerCase();
  switch (c.cmp) {
    case "equals": return v === want;
    case "not_equals": return v !== want;
    case "contains": return want !== "" && v.includes(want);
    case "not_contains": return !v.includes(want);
    case "starts_with": return v.startsWith(want);
    case "ends_with": return v.endsWith(want);
    case "is_empty": return v === "";
    case "not_empty": return v !== "";
    case "in": return want.split(",").map((x) => x.trim()).filter(Boolean).includes(v);
    case "matches": {
      const r = buildSafeRegex(c.value ?? "");
      return r.ok ? safeTest(r.re, raw) : false;
    }
    default: {
      const a = num(raw);
      const b = num(c.value ?? "");
      if (a === null || b === null) return false;
      return c.cmp === "gt" ? a > b : c.cmp === "gte" ? a >= b : c.cmp === "lt" ? a < b : a <= b;
    }
  }
}

/** An empty group matches every row. */
export function evalTree(g: CondGroup, row: Record<string, string>): boolean {
  if (g.rules.length === 0) return true;
  const test = (n: Cond | CondGroup) => (isGroup(n) ? evalTree(n, row) : evalCond(n, row));
  return g.op === "AND" ? g.rules.every(test) : g.rules.some(test);
}

export function describeCond(n: Cond | CondGroup, top = true): string {
  if (isGroup(n)) {
    if (n.rules.length === 0) return "all products";
    const s = n.rules.map((r) => describeCond(r, false)).join(n.op === "AND" ? " and " : " or ");
    return top || n.rules.length === 1 ? s : `(${s})`;
  }
  return `${n.field} ${CMP_LABELS[n.cmp]}${NO_VALUE_CMPS.includes(n.cmp) ? "" : ` "${n.value ?? ""}"`}`;
}

// ---------- filters ----------
export interface FeedFilterConfig { mode: "include" | "exclude"; tree: CondGroup }

/** Filters apply in order. Include keeps only matching rows; exclude drops matching rows. */
export function applyFilters(rows: Record<string, string>[], filters: FeedFilterConfig[]): { kept: Record<string, string>[]; steps: { description: string; before: number; after: number }[] } {
  let cur = rows;
  const steps: { description: string; before: number; after: number }[] = [];
  for (const f of filters) {
    const before = cur.length;
    cur = cur.filter((r) => (f.mode === "include" ? evalTree(f.tree, r) : !evalTree(f.tree, r)));
    steps.push({ description: `${f.mode === "include" ? "Keep only" : "Remove"} products where ${describeCond(f.tree)}`, before, after: cur.length });
  }
  return { kept: cur, steps };
}

// ---------- attribute rules ----------
export interface AttrRule {
  id?: string;
  name: string;
  priority: number;
  condition: CondGroup;
  setAttribute: string;
  /** Literal text; {field} is replaced with that field's value from the same row. */
  setValue: string;
  isEnabled: boolean;
}

export function renderTemplate(tpl: string, row: Record<string, string>): string {
  return tpl.replace(/\{([^{}]{1,80})\}/g, (_m, k: string) => row[k.trim()] ?? "").slice(0, 5000);
}

/**
 * Rules run from the lowest priority number to the highest. For each attribute the first matching rule wins,
 * later rules never overwrite it. Derived values override the mapped value of the same attribute.
 */
export function applyAttributeRules(rules: AttrRule[], row: Record<string, string>): { row: Record<string, string>; applied: { rule: string; attribute: string; value: string }[] } {
  const out = { ...row };
  const done = new Set<string>();
  const applied: { rule: string; attribute: string; value: string }[] = [];
  const sorted = [...rules].filter((r) => r.isEnabled).sort((a, b) => a.priority - b.priority);
  for (const r of sorted) {
    if (done.has(r.setAttribute)) continue;
    if (!evalTree(r.condition, row)) continue;
    const value = renderTemplate(r.setValue, row);
    out[r.setAttribute] = value;
    done.add(r.setAttribute);
    applied.push({ rule: r.name, attribute: r.setAttribute, value });
  }
  return { row: out, applied };
}
