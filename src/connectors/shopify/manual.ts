import { env } from "@/server/env";

export interface ShopifyCheck {
  ok: boolean;
  /** Plain-English reason when ok is false. */
  message?: string;
  shopName?: string;
  currency?: string;
  timezone?: string;
  scopes: string[];
  missingScopes: string[];
}

const NEEDED = ["read_orders", "read_products"];

/** Accepts "mystore", a pasted admin URL, or "mystore.myshopify.com". Returns null when unusable. */
export function parseShopInput(input: string): string | null {
  const raw = input.trim().toLowerCase();
  const bare = raw.replace(/^https?:\/\//, "").replace(/^www\./, "");
  const admin = bare.match(/^admin\.shopify\.com\/store\/([^/?#]+)/);
  const handle = admin ? admin[1] : bare.split(/[/.?#]/)[0].replace(/\s+/g, "-");
  if (!handle || !/^[a-z0-9][a-z0-9-]*$/.test(handle)) return null;
  return `${handle}.myshopify.com`;
}

/** Calls the Shopify Admin API with a candidate token. The token is only sent in a header, never logged. */
export async function validateShopifyToken(shop: string, token: string): Promise<ShopifyCheck> {
  const base: ShopifyCheck = { ok: false, scopes: [], missingScopes: [] };
  let res: Response;
  try {
    res = await fetch(`https://${shop}/admin/api/${env().SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({
        query: "{ shop { name currencyCode ianaTimezone } currentAppInstallation { accessScopes { handle } } }",
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return { ...base, message: "We could not reach that Shopify store. Check the store name and your internet connection." };
  }
  if (res.status === 401 || res.status === 403)
    return { ...base, message: "Shopify rejected this token. Copy the Admin API access token (starts with shpat_) again from your custom app's API credentials page." };
  if (res.status === 404 || (res.status >= 300 && res.status < 400) || res.type === "opaqueredirect")
    return { ...base, message: "Shopify could not find that store. Use the first part of your .myshopify.com address." };
  if (!res.ok) return { ...base, message: `Shopify returned an unexpected error (HTTP ${res.status}). Please try again.` };
  const j = (await res.json().catch(() => null)) as {
    data?: { shop?: { name: string; currencyCode: string; ianaTimezone: string }; currentAppInstallation?: { accessScopes: { handle: string }[] } };
  } | null;
  if (!j?.data?.shop) return { ...base, message: "Shopify rejected this token. Make sure the custom app is installed and the token was copied in full." };
  const scopes = j.data.currentAppInstallation?.accessScopes.map((s) => s.handle) ?? [];
  const missingScopes = NEEDED.filter((s) => !scopes.includes(s) && !scopes.includes(s.replace("read_", "write_")));
  if (missingScopes.length)
    return { ...base, scopes, missingScopes, message: `The token works but is missing permissions: ${missingScopes.join(", ")}. Tick them in your custom app's Admin API scopes, reinstall, and copy the new token.` };
  return { ok: true, scopes, missingScopes, shopName: j.data.shop.name, currency: j.data.shop.currencyCode, timezone: j.data.shop.ianaTimezone };
}
