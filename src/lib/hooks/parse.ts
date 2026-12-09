import { buildSafeRegex, MAX_TEST_LENGTH } from "@/server/safe-regex";

/** Pure hook-value parsing. Index is 1-based for users; -1 means "last part". */
export type HookRule =
  | { kind: "delimiter"; delimiter: string; index: number }
  | { kind: "regex"; pattern: string; group?: string }
  | { kind: "tag"; key: string };

export const MAX_SLOTS = 20;
export const MAX_VALUE_LENGTH = 80;
export const MAX_NAME_LENGTH = 60;
export const COMMON_DELIMITERS = ["|", "_", "-", " - ", "/", ":", ","];

export interface HookAd { name: string; tags?: string[] }

export function cleanValue(v: string | null | undefined): string | null {
  if (v == null) return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, MAX_VALUE_LENGTH) : null;
}

// The shared helper's own detector is not reliable, so we add a strict pre-check here.
const RISKY_GROUP = /\((?:[^()]*?)(?:[+*]|\{\d*,\d*\}|\|)(?:[^()]*?)\)\s*(?:[+*]|\{\d+,?\d*\})/;
const RISKY_BACKREF = /\\[1-9]|\\k</;
export function looksSlow(pattern: string): boolean {
  const flat = pattern.replace(/\\[^1-9k]/g, "x"); // drop escaped chars like \. or \d
  return RISKY_GROUP.test(flat) || RISKY_BACKREF.test(pattern) || /\(\?[=!<]/.test(pattern.replace(/\(\?<[A-Za-z_]/g, "(?N"));
}

/** Returns a friendly error, or null when the rule is usable. */
export function validateRule(rule: HookRule): string | null {
  if (rule.kind === "delimiter") {
    if (!rule.delimiter) return "Choose a separator, like | or _.";
    if (rule.delimiter.length > 5) return "The separator should be short (up to 5 characters).";
    if (!Number.isInteger(rule.index) || (rule.index < 1 && rule.index !== -1)) return "Part number must be 1 or more (or -1 for the last part).";
    if (rule.index > 50) return "Part number is too large.";
    return null;
  }
  if (rule.kind === "regex") {
    if (!rule.pattern.trim()) return "Enter a pattern.";
    if (looksSlow(rule.pattern)) return "That pattern could be very slow. Simplify it (avoid repeating groups).";
    const r = buildSafeRegex(rule.pattern);
    if (!r.ok) return r.error;
    if (rule.group && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(rule.group)) return "Group name can use letters, numbers and _ only.";
    return null;
  }
  if (rule.kind === "tag") {
    if (!rule.key.trim()) return "Enter the tag name, like theme.";
    if (rule.key.length > 40) return "Tag name is too long.";
    return null;
  }
  return "Unknown rule type.";
}

/** Derive the hook value for one ad, or null when the rule does not apply. Never throws. */
export function parseHook(rule: HookRule, ad: HookAd): string | null {
  if (validateRule(rule)) return null;
  if (rule.kind === "delimiter") {
    const parts = ad.name.split(rule.delimiter).map((p) => p.trim());
    if (parts.length < 2) return null; // name does not use this separator at all
    const i = rule.index === -1 ? parts.length - 1 : rule.index - 1;
    return cleanValue(parts[i]);
  }
  if (rule.kind === "regex") {
    const r = buildSafeRegex(rule.pattern);
    if (!r.ok) return null;
    const m = r.re.exec(ad.name.length > MAX_TEST_LENGTH ? ad.name.slice(0, MAX_TEST_LENGTH) : ad.name);
    if (!m) return null;
    if (rule.group) return cleanValue(m.groups?.[rule.group]);
    if (m.groups) { const first = Object.values(m.groups).find((v) => v != null); return cleanValue(first); }
    return cleanValue(m[1] ?? m[0]);
  }
  const key = rule.key.trim().toLowerCase();
  for (const t of ad.tags ?? []) {
    const k = t.indexOf(":") >= 0 ? t.indexOf(":") : t.indexOf("=");
    if (k > 0 && t.slice(0, k).trim().toLowerCase() === key) return cleanValue(t.slice(k + 1));
  }
  return null;
}

export interface Coverage { matched: number; total: number; distinct: number }
export function coverage(rule: HookRule, ads: HookAd[]): Coverage {
  const vals = ads.map((a) => parseHook(rule, a)).filter((v): v is string => v != null);
  return { matched: vals.length, total: ads.length, distinct: new Set(vals).size };
}

/** Coerce stored JSON into a rule (defensive; DB config is untrusted shape). */
export function toRule(config: unknown): HookRule | null {
  if (!config || typeof config !== "object") return null;
  const c = config as Record<string, unknown>;
  if (c.kind === "delimiter" && typeof c.delimiter === "string" && typeof c.index === "number") return { kind: "delimiter", delimiter: c.delimiter, index: c.index };
  if (c.kind === "regex" && typeof c.pattern === "string") return { kind: "regex", pattern: c.pattern, group: typeof c.group === "string" && c.group ? c.group : undefined };
  if (c.kind === "tag" && typeof c.key === "string") return { kind: "tag", key: c.key };
  return null;
}
