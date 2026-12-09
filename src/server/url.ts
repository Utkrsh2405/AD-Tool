import { getSetting } from "@/server/settings/store";
import { pickOrigin, redirectUrisFor, isLocalOriginString, normalizeOrigin, type RedirectUris } from "@/lib/app-url";

export type { RedirectUris };

export interface OriginOpts {
  /** A Request or Headers to derive host/proto from. Defaults to next/headers when in a request context. */
  from?: Request | Headers;
  /** Skip reading app.urlOverride from the DB. */
  skipDb?: boolean;
}

async function requestHeaders(from?: Request | Headers): Promise<Headers | null> {
  if (from) return from instanceof Request ? from.headers : from;
  try {
    const { headers } = await import("next/headers");
    return await headers();
  } catch {
    return null; // cron/worker: no request context
  }
}

/**
 * The public origin of this app (scheme://host, no trailing slash).
 * Precedence: APP_URL env > app.urlOverride (DB) > request (x-forwarded-host/proto, then host)
 * > Vercel (production: VERCEL_PROJECT_PRODUCTION_URL, preview: VERCEL_URL) > http://localhost:3000.
 */
export async function getAppOrigin(opts: OriginOpts = {}): Promise<string> {
  let explicit = process.env.APP_URL || null;
  if (!explicit && !opts.skipDb) {
    try {
      explicit = (await getSetting("app.urlOverride"))?.url ?? null;
    } catch {
      /* DB down: fall through */
    }
  }
  // Forwarded headers are only trusted behind a proxy that rewrites them (Vercel, or TRUST_PROXY=1).
  const trustProxy = !!process.env.VERCEL || process.env.TRUST_PROXY === "1";
  if (!explicit && !trustProxy && process.env.NODE_ENV === "production" && !opts.skipDb) {
    // Self-hosted: pin to the address recorded at setup so a forged Host header cannot redirect OAuth.
    try {
      explicit = (await getSetting("app.setup"))?.lastKnownOrigin ?? null;
    } catch {
      /* fall through */
    }
  }
  const h = await requestHeaders(opts.from);
  return pickOrigin({
    explicit,
    forwardedHost: trustProxy ? h?.get("x-forwarded-host") : null,
    forwardedProto: trustProxy ? h?.get("x-forwarded-proto") : null,
    host: h?.get("host"),
    vercelEnv: process.env.VERCEL_ENV,
    vercelProdUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    vercelUrl: process.env.VERCEL_URL,
  });
}

export async function absoluteUrl(path: string, opts?: OriginOpts): Promise<string> {
  return `${await getAppOrigin(opts)}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function redirectUris(opts?: OriginOpts): Promise<RedirectUris> {
  return redirectUrisFor(await getAppOrigin(opts));
}

export async function isLocalOrigin(opts?: OriginOpts): Promise<boolean> {
  return isLocalOriginString(await getAppOrigin(opts));
}

/** True when the current origin differs from the one recorded at setup (new domain: re-register OAuth URIs). */
export async function originChanged(opts?: OriginOpts): Promise<{ changed: boolean; previous: string | null; current: string }> {
  const current = await getAppOrigin(opts);
  const setup = await getSetting("app.setup");
  const previous = normalizeOrigin(setup?.lastKnownOrigin);
  return { changed: !!previous && previous !== current, previous, current };
}

/** OAuth callback URL for a connector, on the domain the app is being used from. */
export async function redirectUri(platform: "shopify" | "meta" | "google", opts?: OriginOpts): Promise<string> {
  return `${await getAppOrigin(opts)}/api/connect/${platform}/callback`;
}

/** For places with no request context (signed asset links, emails from cron): same precedence as getAppOrigin, including the DB override. */
export async function appOriginNoRequest(): Promise<string> {
  return getAppOrigin({ from: new Headers() });
}

/** Sync, env only (APP_URL / Vercel). Prefer appOriginNoRequest(). */
export function envOrigin(): string {
  return pickOrigin({
    explicit: process.env.APP_URL,
    vercelEnv: process.env.VERCEL_ENV,
    vercelProdUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    vercelUrl: process.env.VERCEL_URL,
  });
}
