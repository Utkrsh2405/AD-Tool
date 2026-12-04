const metricKeys = new Set([
  "grossSales",
  "netSales",
  "discounts",
  "refunds",
  "orders",
  "adSpend",
  "performanceSpend",
  "conversions",
  "clicks",
  "impressions",
]);

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormulaError";
  }
}

export type MetricValues = Record<string, number>;

export function evaluateFormula(formula: string, values: MetricValues): number {
  const tokens = formula.match(/[A-Za-z_][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)|[()+\-*/]/g) ?? [];
  const normalized = formula.replace(/\s+/g, "");
  if (!tokens.length || tokens.join("") !== normalized) {
    throw new FormulaError("Formula contains unsupported characters or syntax.");
  }

  let position = 0;
  const peek = () => tokens[position];
  const consume = () => tokens[position++];

  function parsePrimary(): number {
    const token = consume();
    if (token === undefined) throw new FormulaError("Formula ended unexpectedly.");
    if (token === "(") {
      const result = parseExpression();
      if (consume() !== ")") throw new FormulaError("Formula is missing a closing parenthesis.");
      return result;
    }
    if (token === "+" || token === "-") {
      const value = parsePrimary();
      return token === "-" ? -value : value;
    }

    const numericValue = Number(token);
    if (
      Number.isFinite(numericValue) &&
      (/^\d/.test(token) || /^\.\d+$/.test(token))
    ) {
      return numericValue;
    }
    if (!metricKeys.has(token)) {
      throw new FormulaError(`Unknown metric "${token}".`);
    }
    const value = values[token];
    if (!Number.isFinite(value)) {
      throw new FormulaError(`Metric "${token}" has no finite value.`);
    }
    return value;
  }

  function parseTerm(): number {
    let value = parsePrimary();
    while (peek() === "*" || peek() === "/") {
      const operator = consume();
      const right = parsePrimary();
      if (operator === "/" && right === 0) {
        throw new FormulaError("Division by zero.");
      }
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  }

  function parseExpression(): number {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const operator = consume();
      const right = parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  const result = parseExpression();
  if (position !== tokens.length) throw new FormulaError(`Unexpected token "${peek()}".`);
  if (!Number.isFinite(result)) throw new FormulaError("Formula result is not finite.");
  return result;
}

export function validateFormula(formula: string): void {
  const sampleValues = Object.fromEntries([...metricKeys].map((key) => [key, 1]));
  evaluateFormula(formula, sampleValues);
}
