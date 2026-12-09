"use server";
import { getAppOrigin } from "@/server/url";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { encrypt } from "@/server/crypto/vault";
import { upsertConnection, markConnection } from "@/server/connections/store";
import { enqueueSync } from "@/server/queues";
import { checkRedis, isLocalUrl } from "@/server/setup-status";
import { discover } from "@/connectors/shopify/discover";
import { registerWebhooks } from "@/connectors/shopify/oauth";
import { exchangeClientCredentials, ShopifyTokenError } from "@/connectors/shopify/client-credentials";
import { validateShopifyToken } from "@/connectors/shopify/manual";
import { logAudit } from "@/server/audit";
import { normalizeShopHandle, shopDomain, diffScopes, missingScopesMessage } from "./shopify-helpers";

export interface ShopifyFound { name: string; currency: string; timezone: string; scopesMissing: string[] }
export interface ShopifyResult { ok: boolean; message: string; found?: ShopifyFound; connectionId?: string; queued?: boolean }
export interface ShopifyInput { shop: string; clientId?: string; clientSecret?: string; legacyToken?: string }

const fail = (message: string): ShopifyResult => ({ ok: false, message });
const BAD_SHOP = "That store name does not look right. Use just the first part, like terra-luna-india.";

async function admin() {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, "ADMIN") ? ctx : null;
}

/** Step 1: is this a real Shopify store, and is the one-click path available? */
export async function checkShopifyStore(shop: string): Promise<{ ok: boolean; message: string; handle?: string; oauthAvailable?: boolean }> {
  if (!(await admin())) return { ok: false, message: "Only an admin can connect accounts." };
  const handle = normalizeShopHandle(shop);
  if (!handle) return { ok: false, message: BAD_SHOP };
  try {
    const res = await fetch(`https://${shopDomain(handle)}/admin/oauth/access_token`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials&client_id=x&client_secret=x",
    });
    // A store that does not exist answers 404 (or redirects away); an existing one answers 400/401/403.
    if (res.status === 404 || (res.status >= 300 && res.status < 400))
      return { ok: false, message: "Shopify could not find that store. Check the spelling of your store name." };
  } catch {
    return { ok: false, message: "We could not reach Shopify. Check your internet connection and try again." };
  }
  const e = env();
  const oauthAvailable = !!(e.SHOPIFY_API_KEY && e.SHOPIFY_API_SECRET) && (await getAppOrigin()).startsWith("https://") && !isLocalUrl(await getAppOrigin());
  return { ok: true, handle, message: `Found your store: ${shopDomain(handle)}`, oauthAvailable };
}

/**
 * Validate (without saving) or save and sync. Credentials: Client ID + Client secret (recommended)
 * or a legacy shpat_ token. Secrets are never returned or logged.
 */
async function run(input: ShopifyInput, save: boolean): Promise<ShopifyResult> {
  const ctx = await admin();
  if (!ctx) return fail("Only an admin can connect accounts.");
  const handle = normalizeShopHandle(input.shop);
  if (!handle) return fail(BAD_SHOP);
  const shop = shopDomain(handle);
  const legacy = (input.legacyToken ?? "").trim();
  const clientId = (input.clientId ?? "").trim();
  const clientSecret = (input.clientSecret ?? "").trim();

  let token: string;
  let expiresAt: Date | null = null;
  try {
    if (legacy) {
      if (legacy.length < 20) return fail("Paste the full Admin API token (it starts with shpat_).");
      token = legacy;
    } else {
      if (!clientId || !clientSecret) return fail("Paste both the Client ID and the Client secret from your app's Settings page.");
      const t = await exchangeClientCredentials(shop, clientId, clientSecret);
      token = t.accessToken;
      expiresAt = t.expiresAt;
    }
  } catch (e) {
    return fail(e instanceof ShopifyTokenError ? e.message : "Something went wrong talking to Shopify. Please try again.");
  }

  const check = await validateShopifyToken(shop, token);
  const found: ShopifyFound | undefined = check.shopName
    ? { name: check.shopName, currency: check.currency ?? "", timezone: check.timezone ?? "", scopesMissing: check.missingScopes }
    : undefined;
  if (!check.ok) {
    return { ok: false, found, message: check.missingScopes.length ? missingScopesMessage(check.missingScopes) : check.message ?? "Shopify check failed." };
  }
  // read_all_orders is optional: tip, do not block.
  const noHistory = diffScopes(check.scopes, ["read_all_orders"]).length > 0;
  const note = noHistory ? " Tip: add read_all_orders to see orders older than 60 days." : "";
  if (!save) return { ok: true, found, message: `Found shop: ${found?.name} · ${found?.currency} · ${found?.timezone}.${note}` };

  let connId: string | undefined;
  try {
    const conn = await upsertConnection({
      orgId: ctx.orgId,
      platform: "SHOPIFY",
      externalId: shop,
      displayName: check.shopName ? `${check.shopName} (${shop})` : shop,
      accessToken: token,
      expiresAt,
      scopes: check.scopes,
      connectedById: ctx.userId,
      config: legacy ? { manual: true } : { manual: true, cc: { idEnc: encrypt(clientId), secretEnc: encrypt(clientSecret) } },
    });
    connId = conn.id;
    await discover(conn.id);
    const syncRun = await db.syncRun.create({ data: { orgId: ctx.orgId, platform: "SHOPIFY", connectionId: conn.id, kind: "BACKFILL", status: "QUEUED" } });
    let queued = false;
    if (await checkRedis()) {
      try {
        await enqueueSync("SHOPIFY", { connectionId: conn.id, orgId: ctx.orgId, kind: "BACKFILL", syncRunId: syncRun.id, days: 90 });
        queued = true;
      } catch { /* saved anyway */ }
    }
    const appUrl = await getAppOrigin();
    if (appUrl.startsWith("https://") && !isLocalUrl(appUrl)) await registerWebhooks(conn.id, shop).catch(() => undefined);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "connection.guided_connect", entity: "Connection", entityId: conn.id, after: { platform: "SHOPIFY", method: legacy ? "token" : "client_credentials" } });
    for (const p of ["/onboarding", "/settings/connections", "/settings/setup", "/overview"]) revalidatePath(p);
    return {
      ok: true,
      found,
      connectionId: conn.id,
      queued,
      message: queued ? `Connected ${check.shopName}. Your orders are syncing now.${note}` : "Saved — start the worker to begin syncing.",
    };
  } catch (e) {
    console.error("[connect] shopify guided failed", e instanceof Error ? e.message : "unknown");
    if (connId) await markConnection(connId, "ERROR", "Setup did not finish").catch(() => undefined);
    return fail("Setup hit a problem while saving. Please press Connect again.");
  }
}

/** The "Check" button: validates live, saves nothing. */
export async function validateShopify(input: ShopifyInput): Promise<ShopifyResult> {
  return run(input, false);
}

/** Final step: validate, save encrypted, discover, queue first sync. */
export async function connectShopify(input: ShopifyInput): Promise<ShopifyResult> {
  return run(input, true);
}
