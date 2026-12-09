import { FormulaError, tokenize, type Token } from "./tokenizer";
import { FUNCTION_SPECS } from "./functions";

/** d = depth of the subtree (leaf = 1). */
export type Ast =
  | { t: "num"; v: number; pos: number; d: number }
  | { t: "var"; name: string; pos: number; d: number }
  | { t: "neg" | "not"; e: Ast; pos: number; d: number }
  | { t: "bin"; op: string; l: Ast; r: Ast; pos: number; d: number }
  | { t: "call"; name: string; args: Ast[]; pos: number; d: number };

export const MAX_DEPTH = 40;
export const MAX_NODES = 400;

class Parser {
  private i = 0;
  private nodes = 0;
  constructor(private toks: Token[]) {}

  private peek(): Token {
    return this.toks[this.i];
  }
  private next(): Token {
    return this.toks[this.i++];
  }
  private isOp(...ops: string[]) {
    const t = this.peek();
    return t.type === "op" && ops.includes(t.text);
  }

  private depthOf(pos: number, kids: Ast[]): number {
    if (++this.nodes > MAX_NODES) {
      throw new FormulaError(
        `Formula is too complex (more than ${MAX_NODES} parts). Try splitting it into smaller custom metrics.`,
        pos,
      );
    }
    const d = 1 + Math.max(0, ...kids.map((k) => k.d));
    if (d > MAX_DEPTH) {
      throw new FormulaError(`Formula is nested too deeply (more than ${MAX_DEPTH} levels). Simplify the brackets.`, pos);
    }
    return d;
  }

  private bin(op: string, l: Ast, r: Ast, pos: number): Ast {
    return { t: "bin", op, l, r, pos, d: this.depthOf(pos, [l, r]) };
  }

  parse(): Ast {
    if (this.peek().type === "eof") {
      throw new FormulaError("Formula is empty. Try something like net_sales / ad_spend.", 0);
    }
    const e = this.or();
    const t = this.peek();
    if (t.type !== "eof") this.unexpected(t);
    return e;
  }

  private unexpected(t: Token): never {
    const prev = this.toks[this.i - 1];
    if (t.type === "ident" && prev?.type === "ident") {
      throw new FormulaError(
        `Unexpected "${t.text}". Metric names cannot contain spaces; join words with underscores (for example ${prev.text}_${t.text}).`,
        t.pos,
      );
    }
    if (t.type === "eof") {
      throw new FormulaError("The formula ends too early. Check for a missing value or closing bracket.", t.pos);
    }
    throw new FormulaError(`Unexpected "${t.text}" here. Check the operators and brackets around it.`, t.pos);
  }

  private or(): Ast {
    let l = this.and();
    while (this.isOp("or")) {
      const o = this.next();
      l = this.bin("or", l, this.and(), o.pos);
    }
    return l;
  }
  private and(): Ast {
    let l = this.not();
    while (this.isOp("and")) {
      const o = this.next();
      l = this.bin("and", l, this.not(), o.pos);
    }
    return l;
  }
  private not(): Ast {
    if (this.isOp("not")) {
      const o = this.next();
      const e = this.not();
      return { t: "not", e, pos: o.pos, d: this.depthOf(o.pos, [e]) };
    }
    return this.cmp();
  }
  private cmp(): Ast {
    let l = this.add();
    while (this.isOp("<", "<=", ">", ">=", "==", "!=")) {
      const o = this.next();
      l = this.bin(o.text, l, this.add(), o.pos);
    }
    return l;
  }
  private add(): Ast {
    let l = this.mul();
    while (this.isOp("+", "-")) {
      const o = this.next();
      l = this.bin(o.text, l, this.mul(), o.pos);
    }
    return l;
  }
  private mul(): Ast {
    let l = this.unary();
    while (this.isOp("*", "/", "%")) {
      const o = this.next();
      l = this.bin(o.text, l, this.unary(), o.pos);
    }
    return l;
  }
  private unary(): Ast {
    if (this.isOp("-", "+")) {
      const o = this.next();
      const e = this.unary();
      return o.text === "-" ? { t: "neg", e, pos: o.pos, d: this.depthOf(o.pos, [e]) } : e;
    }
    return this.pow();
  }
  /** Right-associative; binds tighter than unary minus on its left (-2^2 = -4) but allows 2^-1. */
  private pow(): Ast {
    const base = this.primary();
    if (this.isOp("^")) {
      const o = this.next();
      return this.bin("^", base, this.unary(), o.pos);
    }
    return base;
  }

  private primary(): Ast {
    const t = this.next();
    if (t.type === "num") return { t: "num", v: t.value ?? 0, pos: t.pos, d: this.depthOf(t.pos, []) };
    if (t.type === "lparen") {
      const e = this.or();
      const c = this.next();
      if (c.type !== "rparen") throw new FormulaError('Missing closing bracket ")".', c.pos);
      return e;
    }
    if (t.type === "ident") {
      if (this.peek().type === "lparen") return this.call(t);
      return { t: "var", name: t.text, pos: t.pos, d: this.depthOf(t.pos, []) };
    }
    this.i--;
    return this.unexpected(t);
  }

  private call(nameTok: Token): Ast {
    const spec = FUNCTION_SPECS.get(nameTok.text);
    if (!spec) {
      throw new FormulaError(
        `Unknown function "${nameTok.text}". Available: ${[...FUNCTION_SPECS.keys()].join(", ")}.`,
        nameTok.pos,
      );
    }
    this.next(); // (
    const args: Ast[] = [];
    if (this.peek().type !== "rparen") {
      for (;;) {
        args.push(this.or());
        if (this.peek().type === "comma") {
          this.next();
          continue;
        }
        break;
      }
    }
    const c = this.next();
    if (c.type !== "rparen") {
      throw new FormulaError(`Missing closing bracket ")" for ${nameTok.text}().`, c.pos);
    }
    if (args.length < spec.min || args.length > spec.max) {
      const want =
        spec.max === Infinity ? `at least ${spec.min}` : spec.min === spec.max ? `${spec.min}` : `${spec.min} to ${spec.max}`;
      throw new FormulaError(
        `${nameTok.text}() needs ${want} value${spec.max === 1 ? "" : "s"}, but you gave ${args.length}. Usage: ${spec.signature}`,
        nameTok.pos,
      );
    }
    return { t: "call", name: nameTok.text, args, pos: nameTok.pos, d: this.depthOf(nameTok.pos, args) };
  }
}

export function parse(src: string): Ast {
  return new Parser(tokenize(src)).parse();
}
