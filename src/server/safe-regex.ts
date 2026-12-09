/** Guardrails for user-supplied regexes (ReDoS mitigation). Shared by validation and matching. */
export const MAX_PATTERN_LENGTH = 200;
export const MAX_TEST_LENGTH = 150;
export const MAX_RULES = 50;

// Quantified group containing a quantifier or alternation, e.g. (a+)+  (a*)*  (a|a)*  (.+){2,}
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*(?:[+*]|\{\d*,\d*\}|\|)(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,?\d*\})/;
// Backreferences enable exponential matching too.
const BACKREF = /\\[1-9]/;

export type RegexResult = { ok: true; re: RegExp } | { ok: false; error: string };

/** Accepts "foo" or "/foo/flags". Only i, m, s flags are honoured (g/y would make test() stateful). */
export function buildSafeRegex(pattern: string): RegexResult {
  if (pattern.length > MAX_PATTERN_LENGTH) return { ok: false, error: "That pattern is too long." };
  const m = /^\/(.+)\/([a-z]*)$/.exec(pattern);
  const source = m ? m[1] : pattern;
  const flags = new Set<string>(["i"]);
  if (m) for (const f of m[2]) if (f === "m" || f === "s") flags.add(f);
  // Polynomial blow-up: many unbounded quantifiers or large counted repeats (.*.*.*x, (a?){30}a{30}).
  const unbounded = (source.match(/(?<!\\)(?:[+*]|\{\d+,\})/g) ?? []).length;
  const bigCount = /\{(\d+)(?:,\d*)?\}/g;
  let big = false;
  for (const mm of source.matchAll(bigCount)) if (Number(mm[1]) > 10) big = true;
  if (unbounded > 2 || big) return { ok: false, error: "That pattern could be very slow. Use at most two repeating parts (like .* or +)." };
  if (NESTED_QUANTIFIER.test(source) || BACKREF.test(source)) {
    return { ok: false, error: "That pattern could be very slow. Simplify it (avoid repeating groups)." };
  }
  try {
    return { ok: true, re: new RegExp(source, [...flags].join("")) };
  } catch {
    return { ok: false, error: "That pattern isn't valid." };
  }
}

/** Test against a bounded prefix so a pathological pattern cannot run on huge text. */
export function safeTest(re: RegExp, s: string): boolean {
  return re.test(s.length > MAX_TEST_LENGTH ? s.slice(0, MAX_TEST_LENGTH) : s);
}
