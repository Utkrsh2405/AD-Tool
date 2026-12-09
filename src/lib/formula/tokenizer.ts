/** Hand-written tokenizer for the safe formula language. No eval. */

export class FormulaError extends Error {
  constructor(message: string, public position?: number) {
    super(message);
    this.name = "FormulaError";
  }
}

export type TokenType = "num" | "ident" | "op" | "lparen" | "rparen" | "comma" | "eof";

export interface Token {
  type: TokenType;
  /** Operator text, identifier (lower-cased) or number as written. */
  text: string;
  value?: number;
  pos: number;
}

export const MAX_FORMULA_LENGTH = 500;
const WORD_OPS = new Set(["and", "or", "not"]);

const isDigit = (c: string) => c >= "0" && c <= "9";
const isIdentStart = (c: string) => /[a-zA-Z_]/.test(c);
const isIdentChar = (c: string) => /[a-zA-Z0-9_]/.test(c);

export function tokenize(src: string): Token[] {
  if (src.length > MAX_FORMULA_LENGTH) {
    throw new FormulaError(
      `Formula is too long (${src.length} characters). The limit is ${MAX_FORMULA_LENGTH}.`,
      MAX_FORMULA_LENGTH,
    );
  }
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    const start = i;
    if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      while (isDigit(src[i] ?? "")) i++;
      if (src[i] === ".") {
        i++;
        while (isDigit(src[i] ?? "")) i++;
      }
      if ((src[i] === "e" || src[i] === "E") && /^[+-]?\d/.test(src.slice(i + 1, i + 3))) {
        i += 2;
        while (isDigit(src[i] ?? "")) i++;
      }
      const text = src.slice(start, i);
      let value = Number(text);
      if (!Number.isFinite(value)) throw new FormulaError(`The number "${text}" is too large.`, start);
      // Percent literal: "12%" directly after digits, unless an operand follows (then it is modulo).
      if (src[i] === "%") {
        const rest = src.slice(i + 1).trimStart();
        if (rest === "" || !/^[0-9a-zA-Z_.(]/.test(rest) || /^(and|or)\b/i.test(rest)) {
          value = value / 100;
          i++;
        }
      }
      out.push({ type: "num", text: src.slice(start, i), value, pos: start });
      continue;
    }
    if (isIdentStart(c)) {
      while (isIdentChar(src[i] ?? "")) i++;
      const text = src.slice(start, i).toLowerCase();
      out.push(WORD_OPS.has(text) ? { type: "op", text, pos: start } : { type: "ident", text, pos: start });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "==" || two === "!=") {
      out.push({ type: "op", text: two, pos: start });
      i += 2;
      continue;
    }
    if ("+-*/%^<>".includes(c)) {
      out.push({ type: "op", text: c, pos: start });
      i++;
      continue;
    }
    if (c === "(") { out.push({ type: "lparen", text: c, pos: start }); i++; continue; }
    if (c === ")") { out.push({ type: "rparen", text: c, pos: start }); i++; continue; }
    if (c === ",") { out.push({ type: "comma", text: c, pos: start }); i++; continue; }
    if (c === "=") throw new FormulaError('Use "==" to compare two values. A single "=" is not supported.', start);
    throw new FormulaError(
      `Unexpected character "${c}". Use only numbers, metric names, + - * / ^ and brackets.`,
      start,
    );
  }
  out.push({ type: "eof", text: "", pos: src.length });
  return out;
}
