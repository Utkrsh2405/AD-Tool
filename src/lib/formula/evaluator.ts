import type { Ast } from "./parser";
import { FUNCTION_SPECS } from "./functions";

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const fin = (x: number): number | null => (Number.isFinite(x) ? x : null);

export function evaluate(ast: Ast, vars: Record<string, number | null | undefined>): number | null {
  switch (ast.t) {
    case "num":
      return fin(ast.v);
    case "var": {
      if (!hasOwn(vars, ast.name)) return null;
      const v = vars[ast.name];
      return typeof v === "number" ? fin(v) : null;
    }
    case "neg": {
      const v = evaluate(ast.e, vars);
      return v === null ? null : fin(-v);
    }
    case "not": {
      const v = evaluate(ast.e, vars);
      return v === null ? null : v === 0 ? 1 : 0;
    }
    case "bin": {
      const a = evaluate(ast.l, vars);
      const b = evaluate(ast.r, vars);
      if (a === null || b === null) return null;
      switch (ast.op) {
        case "+": return fin(a + b);
        case "-": return fin(a - b);
        case "*": return fin(a * b);
        case "/": return b === 0 ? null : fin(a / b);
        case "%": return b === 0 ? null : fin(a % b);
        case "^": return fin(Math.pow(a, b));
        case "<": return a < b ? 1 : 0;
        case "<=": return a <= b ? 1 : 0;
        case ">": return a > b ? 1 : 0;
        case ">=": return a >= b ? 1 : 0;
        case "==": return a === b ? 1 : 0;
        case "!=": return a !== b ? 1 : 0;
        case "and": return a !== 0 && b !== 0 ? 1 : 0;
        case "or": return a !== 0 || b !== 0 ? 1 : 0;
        default: return null;
      }
    }
    case "call": {
      const spec = FUNCTION_SPECS.get(ast.name);
      if (!spec) return null;
      const args = ast.args.map((a) => evaluate(a, vars));
      if (spec.strict && args.some((x) => x === null)) return null;
      const r = spec.impl(args);
      return r === null ? null : fin(r);
    }
  }
}

export function extractVariables(ast: Ast): string[] {
  const out = new Set<string>();
  const walk = (n: Ast): void => {
    if (n.t === "var") out.add(n.name);
    else if (n.t === "neg" || n.t === "not") walk(n.e);
    else if (n.t === "bin") {
      walk(n.l);
      walk(n.r);
    } else if (n.t === "call") n.args.forEach(walk);
  };
  walk(ast);
  return [...out];
}
