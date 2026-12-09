/** Pure helpers for reading and rewriting a .env file while preserving everything else. */

export interface EnvEntry { key: string; value: string; line: number }

const KEY_LINE = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

function unquote(raw: string): string {
  const v = raw.trim();
  if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) return v.slice(1, -1);
  return v;
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const m = KEY_LINE.exec(line);
    if (m) out[m[2]] = unquote(m[4]);
  }
  return out;
}

/** Values must be a single line with no quotes or control characters. */
export function isSafeValue(v: string): boolean {
  return v.length > 0 && v.length <= 512 && !/[\r\n"'`\\\u0000-\u001f]/.test(v);
}

/** Replace existing KEY= lines (keeping comments, order, quoting style, line endings) or append new keys. */
export function updateEnv(text: string, values: Record<string, string>): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.split(/\r?\n/) : [];
  const pending = new Map(Object.entries(values));
  const next = lines.map((line) => {
    if (/^\s*#/.test(line)) return line;
    const m = KEY_LINE.exec(line);
    if (!m || !pending.has(m[2])) return line;
    const val = pending.get(m[2])!;
    pending.delete(m[2]);
    const old = m[4].trim();
    const q = old.startsWith('"') ? '"' : old.startsWith("'") ? "'" : "";
    return `${m[1]}${m[2]}${m[3]}${q}${val}${q}`;
  });
  if (pending.size) {
    while (next.length && next[next.length - 1] === "") next.pop();
    for (const [k, v] of pending) next.push(`${k}=${v}`);
    next.push("");
  }
  return next.join(eol);
}

export function maskLast4(v: string): string {
  return v.length <= 4 ? "••••" : `••••${v.slice(-4)}`;
}
