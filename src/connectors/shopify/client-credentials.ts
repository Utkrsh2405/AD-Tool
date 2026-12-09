import { friendlyTokenError } from "@/server/connect/shopify-helpers";

export interface ClientCredentialsToken {
  accessToken: string;
  scopes: string[];
  expiresAt: Date;
}

export class ShopifyTokenError extends Error {}

/** Exchanges Dev Dashboard Client ID/secret for a 24h Admin API token. Secrets never appear in errors. */
export async function exchangeClientCredentials(shop: string, clientId: string, clientSecret: string): Promise<ClientCredentialsToken> {
  let res: Response;
  try {
    res = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }).toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ShopifyTokenError("We could not reach that Shopify store. Check the store name and your internet connection.");
  }
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new ShopifyTokenError(friendlyTokenError(res.status >= 300 && res.status < 400 ? 404 : res.status, text));
  let j: { access_token?: string; scope?: string; expires_in?: number } = {};
  try { j = JSON.parse(text); } catch { /* handled below */ }
  if (!j.access_token) throw new ShopifyTokenError(friendlyTokenError(500, ""));
  return {
    accessToken: j.access_token,
    scopes: (j.scope ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    expiresAt: new Date(Date.now() + (j.expires_in ?? 86399) * 1000),
  };
}
