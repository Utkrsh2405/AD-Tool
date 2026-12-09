/** Function table. Impl args are already evaluated; null = unknown value. */

type Num = number | null;

export interface FunctionSpec {
  name: string;
  signature: string;
  description: string;
  min: number;
  max: number;
  /** If true any null argument makes the result null before impl runs. */
  strict: boolean;
  impl: (a: Num[]) => Num;
}

const S = (
  name: string,
  signature: string,
  description: string,
  min: number,
  max: number,
  impl: (a: number[]) => Num,
): FunctionSpec => ({
  name,
  signature,
  description,
  min,
  max,
  strict: true,
  // strict functions only ever receive non-null numbers
  impl: (a) => impl(a as number[]),
});

const roundHalfAway = (x: number, d: number) => {
  const f = 10 ** Math.max(0, Math.min(10, Math.trunc(d)));
  return (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
};

const SPECS: FunctionSpec[] = [
  S("min", "min(a, b, ...)", "Smallest of the values.", 1, Infinity, (a) => Math.min(...a)),
  S("max", "max(a, b, ...)", "Largest of the values.", 1, Infinity, (a) => Math.max(...a)),
  S("abs", "abs(x)", "Value without its minus sign.", 1, 1, (a) => Math.abs(a[0])),
  S("round", "round(x, digits?)", "Round to a number of decimal places (default 0).", 1, 2, (a) =>
    roundHalfAway(a[0], a[1] ?? 0),
  ),
  S("floor", "floor(x)", "Round down.", 1, 1, (a) => Math.floor(a[0])),
  S("ceil", "ceil(x)", "Round up.", 1, 1, (a) => Math.ceil(a[0])),
  S("sqrt", "sqrt(x)", "Square root (blank for negative numbers).", 1, 1, (a) =>
    a[0] < 0 ? null : Math.sqrt(a[0]),
  ),
  S("pow", "pow(x, y)", "x raised to the power y.", 2, 2, (a) => Math.pow(a[0], a[1])),
  S("log", "log(x)", "Natural logarithm (blank for zero or negative).", 1, 1, (a) =>
    a[0] <= 0 ? null : Math.log(a[0]),
  ),
  S("clamp", "clamp(x, lo, hi)", "Keep x between lo and hi.", 3, 3, (a) =>
    Math.min(Math.max(a[0], a[1]), a[2]),
  ),
  {
    name: "if",
    signature: "if(condition, then, else)",
    description: "Picks 'then' when the condition is true (non-zero), otherwise 'else'.",
    min: 3,
    max: 3,
    strict: false,
    impl: (a) => (a[0] === null ? null : a[0] !== 0 ? a[1] : a[2]),
  },
  {
    name: "safe_div",
    signature: "safe_div(a, b, fallback?)",
    description: "a / b, but gives the fallback (default 0) when b is zero or a value is missing.",
    min: 2,
    max: 3,
    strict: false,
    impl: (a) => {
      const fb = a.length > 2 ? a[2] : 0;
      if (a[0] === null || a[1] === null || a[1] === 0) return fb;
      return a[0] / a[1];
    },
  },
  {
    name: "coalesce",
    signature: "coalesce(a, b, ...)",
    description: "First value that is not missing.",
    min: 1,
    max: Infinity,
    strict: false,
    impl: (a) => a.find((x) => x !== null) ?? null,
  },
];

export const FUNCTION_SPECS: ReadonlyMap<string, FunctionSpec> = new Map(SPECS.map((s) => [s.name, s]));

export const FORMULA_FUNCTIONS: { name: string; signature: string; description: string }[] = SPECS.map(
  ({ name, signature, description }) => ({ name, signature, description }),
);
