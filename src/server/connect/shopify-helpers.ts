/** Pure, dependency-free helpers for the Shopify guided flow (safe to import from client and tests). */

export const SHOPIFY_REQUIRED_SCOPES = ["read_orders", "read_products"] as const;
export const SHOPIFY_RECOMMENDED_SCOPES = [
  "read_orders",
  "read_all_orders",
  "read_products",
  "read_inventory",
  "read_locations",
  "read_customers",
  "read_discounts",
  "read_fulfillments",
] as const;

/** "terra-luna-india", "Terra Luna.myshopify.com", pasted admin URLs -> "terra-luna-india" (or null). */
export function normalizeShopHandle(input: string | null | undefined): string | null {
  let raw = (input ?? "").trim().toLowerCase();
  if (!raw) return null;
  raw = raw.replace(/^https?:\/\//, "").replace(/^www\./, "");
  const admin = raw.match(/^admin\.shopify\.com\/store\/([^/?#\s]+)/);
  let handle: string;
  if (admin) handle = admin[1];
  else {
    const host = raw.split(/[/?#]/)[0];
    handle = host.endsWith(".myshopify.com") ? host.slice(0, -".myshopify.com".length) : host.includes(".") ? "" : host;
    handle = handle.replace(/\s+/g, "-");
  }
  return /^[a-z0-9][a-z0-9-]{0,59}$/.test(handle) && !handle.endsWith("-") ? handle : null;
}

export const shopDomain = (handle: string) => `${handle}.myshopify.com`;

/** Which scopes are missing; write_x satisfies read_x, read_all_orders is optional-but-reported separately. */
export function diffScopes(granted: string[], required: readonly string[] = SHOPIFY_REQUIRED_SCOPES): string[] {
  const g = new Set(granted);
  return required.filter((s) => !g.has(s) && !g.has(s.replace(/^read_/, "write_")));
}

export function missingScopesMessage(missing: string[]): string {
  if (!missing.length) return "";
  return `Your app is missing: ${missing.join(", ")}. In the Dev Dashboard open your app, add them under Versions, click Release, then open your store's Apps page and approve the update. Then press Check again.`;
}

/** Map Shopify token-endpoint failures to a plain fix. Never echoes raw API text. */
export function friendlyTokenError(status: number, body: string): string {
  if (/shop_not_permitted|cannot be performed on this shop/i.test(body))
    return "Shopify will not let this app connect to that store. Create the app in the same organization that owns your store (open dev.shopify.com and pick your store's organization), then try again.";
  if (status === 400 || status === 401 || /invalid_client|invalid_request|Invalid API key/i.test(body))
    return "Shopify did not accept the Client ID and Client secret. Copy both again from your app's Settings page, and make sure the app is installed on your store.";
  if (status === 404) return "Shopify could not find that store. Check the store name.";
  return "Shopify gave an unexpected answer. Please try again in a minute.";
}

/** Renew when fewer than this many ms remain. */
export const TOKEN_RENEW_BEFORE_MS = 10 * 60_000;
export const needsRenewal = (expiresAt: Date | null | undefined, now = Date.now()) =>
  !!expiresAt && expiresAt.getTime() - now < TOKEN_RENEW_BEFORE_MS;
