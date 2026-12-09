import { getAppOrigin } from "@/server/url";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { OAuthModule } from "../types";
import { env, requireEnv } from "@/server/env";
import { upsertConnection } from "@/server/connections/store";
import { shopifyGraphql } from "./client";

const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

export function normalizeShop(raw: string | null | undefined): string {
  const s = (raw ?? "").trim().toLowerCase();
  if (!SHOP_RE.test(s)) throw new Error("Invalid Shopify shop domain");
  return s;
}

/** Shopify signs the sorted query string (minus hmac) with the app secret, hex encoded. */
function verifyHmac(params: URLSearchParams, secret: string): boolean {
  const given = params.get("hmac");
  if (!given) return false;
  const msg = [...params.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const expected = createHmac("sha256", secret).update(msg).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const TOPICS = [
  "ORDERS_CREATE",
  "ORDERS_UPDATED",
  "ORDERS_CANCELLED",
  "REFUNDS_CREATE",
  "PRODUCTS_UPDATE",
  "PRODUCTS_DELETE",
  "INVENTORY_LEVELS_UPDATE",
  "APP_UNINSTALLED",
] as const;

export async function registerWebhooks(connectionId: string, shop: string) {
  const callbackUrl = `${await getAppOrigin()}/api/webhooks/shopify`;
  for (const topic of TOPICS) {
    try {
      const r = await shopifyGraphql<{ webhookSubscriptionCreate: { userErrors: { message: string }[] } }>(
        connectionId,
        shop,
        `mutation($t: WebhookSubscriptionTopic!, $u: URL!) {
          webhookSubscriptionCreate(topic: $t, webhookSubscription: { callbackUrl: $u, format: JSON }) {
            userErrors { message }
          }
        }`,
        { t: topic, u: callbackUrl },
      );
      const bad = r.webhookSubscriptionCreate.userErrors.filter((e) => !/already|taken|exists/i.test(e.message));
      if (bad.length) console.warn(`[shopify] webhook ${topic} not registered: ${bad[0].message}`);
    } catch (e) {
      // Non-fatal: the scheduled INTRADAY sync keeps data fresh anyway.
      console.warn(`[shopify] webhook ${topic} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

export const oauth: OAuthModule = {
  buildAuthUrl({ state, redirectUri, shop }) {
    const { SHOPIFY_API_KEY } = requireEnv("SHOPIFY_API_KEY");
    const u = new URL(`https://${normalizeShop(shop)}/admin/oauth/authorize`);
    u.searchParams.set("client_id", SHOPIFY_API_KEY);
    u.searchParams.set("scope", env().SHOPIFY_SCOPES);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("state", state);
    return u.toString();
  },

  async handleCallback({ params, orgId, userId, shop: stateShop }) {
    const { SHOPIFY_API_KEY, SHOPIFY_API_SECRET } = requireEnv("SHOPIFY_API_KEY", "SHOPIFY_API_SECRET");
    if (!verifyHmac(params, SHOPIFY_API_SECRET)) throw new Error("Shopify HMAC verification failed");
    const shop = normalizeShop(params.get("shop"));
    if (!stateShop || shop !== stateShop) throw new Error("Shop does not match the one that started the connection");
    const code = params.get("code");
    if (!code) throw new Error("Missing authorization code");

    const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: SHOPIFY_API_KEY, client_secret: SHOPIFY_API_SECRET, code }),
    });
    if (!res.ok) throw new Error(`Shopify token exchange failed (HTTP ${res.status})`);
    const tok = (await res.json()) as { access_token?: string; scope?: string };
    if (!tok.access_token) throw new Error("Shopify returned no access token");

    const conn = await upsertConnection({
      orgId,
      platform: "SHOPIFY",
      externalId: shop,
      displayName: shop,
      accessToken: tok.access_token,
      scopes: (tok.scope ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      connectedById: userId,
    });
    await registerWebhooks(conn.id, shop);
    return { connectionId: conn.id };
  },
};
