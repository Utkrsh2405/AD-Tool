/**
 * Only allow redirects to a path on this same site. Blocks "//evil.com", "/\evil.com", "https://evil.com",
 * "javascript:" and anything with control characters. An absolute URL is accepted only when its origin
 * equals `origin` (then reduced to its path).
 */
export function safeCallbackPath(raw: string | null | undefined, origin?: string, fallback = "/overview"): string {
  if (!raw || raw.length > 2000) return fallback;
  let v = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(v)) return fallback;
  if (/%(?:0[0-9a-f]|1[0-9a-f]|7f|5c|2f2f)/i.test(v.split("?")[0])) return fallback;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(v)) {
    try {
      const u = new URL(v);
      if (!origin || u.origin !== origin) return fallback;
      v = u.pathname + u.search + u.hash;
    } catch {
      return fallback;
    }
  }
  if (!v.startsWith("/") || v.startsWith("//")) return fallback;
  if (v === "/login" || v.startsWith("/login?") || v.startsWith("/login/")) return fallback;
  return v;
}
