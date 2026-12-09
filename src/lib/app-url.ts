/** Pure, client-safe URL helpers. No env, no next/headers. */
export function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `${/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(s) ? "http" : "https"}://${s}`;
  if (/\s/.test(s)) return null; // some runtimes percent-encode spaces in hosts instead of throwing
  try {
    const u = new URL(s);
    if (!/^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9._-]*[a-z0-9])?)$/i.test(u.hostname)) return null;
    return u.origin; // strips path and trailing slash
  } catch {
    return null;
  }
}

export function isLocalHostname(h: string): boolean {
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".localhost");
}

export function isLocalOriginString(origin: string): boolean {
  try {
    return isLocalHostname(new URL(origin).hostname);
  } catch {
    return true;
  }
}

export interface RedirectUris {
  origin: string;
  googleSignIn: string;
  googleAds: string;
  meta: string;
  shopify: string;
  shopifyWebhook: string;
}

export function redirectUrisFor(originIn: string): RedirectUris {
  const origin = normalizeOrigin(originIn) ?? "http://localhost:3000";
  return {
    origin,
    googleSignIn: `${origin}/api/auth/callback/google`,
    googleAds: `${origin}/api/connect/google/callback`,
    meta: `${origin}/api/connect/meta/callback`,
    shopify: `${origin}/api/connect/shopify/callback`,
    shopifyWebhook: `${origin}/api/webhooks/shopify`,
  };
}

/** Client-side: compute from the browser's current address. */
export function clientRedirectUris(): RedirectUris {
  return redirectUrisFor(typeof window === "undefined" ? "http://localhost:3000" : window.location.origin);
}

export interface OriginInputs {
  explicit?: string | null; // APP_URL env or app.urlOverride
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  host?: string | null;
  vercelEnv?: string | null;
  vercelProdUrl?: string | null;
  vercelUrl?: string | null;
}

/** Pure precedence logic: explicit > request > Vercel > localhost. */
export function pickOrigin(i: OriginInputs): string {
  const ex = normalizeOrigin(i.explicit);
  // A localhost APP_URL copied into a live deployment must not pin the app to localhost.
  const live = !!(i.vercelEnv || i.vercelUrl || i.vercelProdUrl);
  if (ex && !(isLocalOriginString(ex) && live)) return ex;
  const host = (i.forwardedHost ?? i.host ?? "").split(",")[0]?.trim();
  if (host) {
    const first = (i.forwardedProto ?? "").split(",")[0]?.trim().toLowerCase();
    const proto = first === "http" || first === "https" ? first : isLocalHostname(host.replace(/:\d+$/, "")) ? "http" : "https";
    const o = normalizeOrigin(`${proto}://${host}`);
    if (o) return o;
  }
  const v =
    i.vercelEnv === "production"
      ? normalizeOrigin(i.vercelProdUrl) ?? normalizeOrigin(i.vercelUrl)
      : normalizeOrigin(i.vercelUrl) ?? normalizeOrigin(i.vercelProdUrl);
  return v ?? "http://localhost:3000";
}
