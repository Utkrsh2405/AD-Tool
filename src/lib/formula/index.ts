import type { CustomMetricDef, MetricValues } from "@/lib/metrics/types";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { evaluate, extractVariables } from "./evaluator";
import { FORMULA_FUNCTIONS, FUNCTION_SPECS } from "./functions";
import { parse, type Ast } from "./parser";
import { FormulaError } from "./tokenizer";

export { evaluate, extractVariables, FORMULA_FUNCTIONS };
export type { Ast };

export type CompileResult =
  | { ok: true; ast: Ast; variables: string[] }
  | { ok: false; error: string; position?: number };

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
const RESERVED_WORDS = new Set(["and", "or", "not"]);

export function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function nearest(name: string, options: string[]): string | null {
  let best: string | null = null;
  let bestD = 3;
  for (const o of options) {
    const d = levenshtein(name, o);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function firstPositions(ast: Ast, into: Map<string, number>): void {
  if (ast.t === "var") {
    if (!into.has(ast.name)) into.set(ast.name, ast.pos);
  } else if (ast.t === "neg" || ast.t === "not") firstPositions(ast.e, into);
  else if (ast.t === "bin") {
    firstPositions(ast.l, into);
    firstPositions(ast.r, into);
  } else if (ast.t === "call") ast.args.forEach((a) => firstPositions(a, into));
}

export function compile(formula: string, allowedVars: string[]): CompileResult {
  try {
    const ast = parse(formula);
    const variables = extractVariables(ast);
    const allowed = new Set(allowedVars.map((v) => v.toLowerCase()).filter((v) => !FORBIDDEN.has(v)));
    const positions = new Map<string, number>();
    firstPositions(ast, positions);
    for (const v of variables) {
      if (allowed.has(v)) continue;
      const position = positions.get(v);
      if (FORBIDDEN.has(v)) return { ok: false, error: `"${v}" is not a valid name.`, position };
      const fn = FUNCTION_SPECS.get(v);
      if (fn) return { ok: false, error: `"${v}" is a function. Write it with brackets, like ${fn.signature}.`, position };
      const guess = nearest(v, [...allowed]);
      return {
        ok: false,
        error: guess
          ? `Unknown metric "${v}". Did you mean ${guess}?`
          : `Unknown metric "${v}". Pick one of the available metrics or define it as a constant.`,
        position,
      };
    }
    return { ok: true, ast, variables };
  } catch (e) {
    if (e instanceof FormulaError) return { ok: false, error: e.message, position: e.position };
    return { ok: false, error: "Could not read this formula." };
  }
}

/** null = valid. `reservedKeys` = base metric keys the new key must not collide with. */
export function validateMetricKey(key: string, reservedKeys: string[] = []): string | null {
  if (!/^[a-z][a-z0-9_]*$/.test(key)) {
    return "Use lowercase letters, numbers and underscores only, starting with a letter (e.g. true_mer).";
  }
  if (key.length < 2 || key.length > 40) return "Key must be 2 to 40 characters long.";
  if (FORBIDDEN.has(key)) return `"${key}" is not allowed as a key.`;
  if (FUNCTION_SPECS.has(key) || RESERVED_WORDS.has(key)) return `"${key}" is a reserved word. Pick another key.`;
  if (reservedKeys.includes(key)) return `"${key}" is already a built-in metric. Pick another key.`;
  return null;
}

/**
 * Evaluates custom metrics on top of base values. Returns base values merged with the
 * custom results (custom wins on key clash). Invalid, cyclic or failing metrics yield null.
 */
export function evaluateCustomMetrics(defs: CustomMetricDef[], base: MetricValues): MetricValues {
  const byKey = new Map<string, CustomMetricDef>();
  for (const d of defs) byKey.set(d.key.toLowerCase(), d);
  const baseKeys = Object.keys(base);
  const results = new Map<string, number | null>();
  const cyclic = new Set<string>();
  const stack: string[] = [];

  const resolve = (key: string): number | null => {
    if (results.has(key)) return results.get(key) ?? null;
    const idx = stack.indexOf(key);
    if (idx >= 0) {
      stack.slice(idx).forEach((k) => cyclic.add(k));
      return null;
    }
    const def = byKey.get(key);
    if (!def) return null;
    stack.push(key);
    const consts = new Map<string, number>();
    for (const [k, v] of Object.entries(def.variables ?? {})) {
      const lk = k.toLowerCase();
      if (typeof v === "number" && !FORBIDDEN.has(lk)) consts.set(lk, v);
    }
    const c = compile(def.formula, [...baseKeys, ...byKey.keys(), ...consts.keys()]);
    let value: number | null = null;
    if (c.ok) {
      const env = Object.create(null) as Record<string, number | null | undefined>;
      for (const v of c.variables) {
        if (consts.has(v)) env[v] = consts.get(v);
        else if (byKey.has(v)) env[v] = resolve(v);
        else if (Object.prototype.hasOwnProperty.call(base, v)) env[v] = base[v];
      }
      value = evaluate(c.ast, env);
    }
    stack.pop();
    const out = cyclic.has(key) ? null : value;
    results.set(key, out);
    return out;
  };

  const merged: MetricValues = { ...base };
  for (const key of byKey.keys()) merged[key] = resolve(key);
  return merged;
}

/** Percent values are fractions (0.12 -> 12%). */
export function formatPreview(
  value: number | null,
  format: "inr" | "number" | "percent" | "multiplier",
): string {
  if (value === null || !Number.isFinite(value)) return "—";
  switch (format) {
    case "inr":
      return formatInr(value, { compact: true });
    case "number":
      return formatNumberIndian(value, Number.isInteger(value) || Math.abs(value) >= 100 ? 0 : 2);
    case "percent":
      return `${(value * 100).toFixed(1).replace(/\.0$/, "")}%`;
    case "multiplier":
      return `${value.toFixed(2)}x`;
  }
}
