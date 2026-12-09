import { toBool, toNumber } from "./evaluate";
import { fieldMeta } from "./fields";
import { MAX_DEPTH, MAX_RULES, type Group, type Rule, type RuleTree } from "./types";

type Res = { ok: true; tree: RuleTree } | { ok: false; error: string };
class Bad extends Error {}
const bad = (m: string): never => {
  throw new Bad(m);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function cleanRule(o: Record<string, unknown>): Rule {
  const meta = fieldMeta(String(o.field));
  if (!meta) return bad(`Unknown field "${String(o.field)}".`);
  const cmp = String(o.cmp);
  if (!(meta.cmps as string[]).includes(cmp)) return bad(`"${meta.label}" can't be compared using "${cmp}".`);
  const multi = cmp === "in" || cmp === "not_in";
  let raw = o.value;
  if (multi && typeof raw === "string") raw = raw.split(",");
  if (multi) {
    if (!Array.isArray(raw)) return bad(`"${meta.label}" needs a list of values.`);
    const vals = raw.map((x) => (meta.kind === "number" ? toNumber(x) : String(x).trim())).filter((x) => x !== "");
    if (vals.length === 0) return bad(`Add at least one value for "${meta.label}".`);
    if (vals.some((x) => typeof x === "number" && Number.isNaN(x))) return bad(`"${meta.label}" needs numbers.`);
    return { field: meta.field, cmp: cmp as Rule["cmp"], value: vals as (string | number)[] };
  }
  if (Array.isArray(raw) || isObj(raw) || raw === null || raw === undefined) return bad(`"${meta.label}" needs a single value.`);
  if (meta.kind === "number") {
    const n = toNumber(raw);
    if (!Number.isFinite(n)) return bad(`"${meta.label}" needs a number.`);
    return { field: meta.field, cmp: cmp as Rule["cmp"], value: n };
  }
  if (meta.kind === "bool") {
    const b = toBool(raw);
    if (b === null) return bad(`"${meta.label}" must be yes or no.`);
    return { field: meta.field, cmp: cmp as Rule["cmp"], value: b };
  }
  const s = String(raw).trim();
  if (s === "") return bad(`Enter a value for "${meta.label}".`);
  if (s.length > 200) return bad(`Value for "${meta.label}" is too long.`);
  return { field: meta.field, cmp: cmp as Rule["cmp"], value: s };
}

function cleanGroup(o: unknown, depth: number, count: { n: number }): Group {
  if (!isObj(o)) return bad("Each group must be an object.");
  if (depth > MAX_DEPTH) return bad(`Groups can be nested at most ${MAX_DEPTH} levels deep.`);
  if (o.op !== "AND" && o.op !== "OR") return bad("A group must be AND or OR.");
  if (!Array.isArray(o.rules) || o.rules.length === 0) return bad("A group can't be empty. Add a rule or remove the group.");
  const op = o.op;
  const rules = o.rules.map((r: unknown): Rule | Group => {
    if (!isObj(r)) return bad("Invalid rule.");
    if ("op" in r) return cleanGroup(r, depth + 1, count);
    count.n += 1;
    if (count.n > MAX_RULES) bad(`Too many rules (max ${MAX_RULES}).`);
    return cleanRule(r);
  });
  return { op, rules };
}

export function validateTree(tree: unknown): Res {
  try {
    return { ok: true, tree: cleanGroup(tree, 1, { n: 0 }) };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message };
    return { ok: false, error: "Invalid rule tree." };
  }
}
