import { MembershipRole, Platform } from "@prisma/client";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError, requireWorkspaceRole } from "@/lib/authorization";
import {
  clearOAuthStateCookie,
  platformSlug,
  verifyOAuthState,
  OAuthStateError,
} from "@/lib/oauth-state";
import { storeCredential } from "@/lib/integrations/store-credential";
import {
  enqueueIntegrationSync,
  scheduleIntegrationSync,
} from "@/lib/sync-queue";
import { prisma } from "@/lib/prisma";

const platformBySlug: Record<string, Platform> = {
  shopify: "SHOPIFY",
  meta: "META",
  "google-ads": "GOOGLE_ADS",
};

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
});

class OAuthExchangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthExchangeError";
  }
}

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

function callbackUri(platform: Platform) {
  return new URL(
    `/api/integrations/${platformSlug(platform)}/callback`,
    requiredEnv("NEXT_PUBLIC_APP_URL"),
  ).toString();
}

function splitScopes(scope: string | undefined, fallback: string[]) {
  return scope
    ? scope.split(/[,\s]+/).filter(Boolean)
    : fallback;
}

function verifyShopifyHmac(request: NextRequest, secret: string) {
  const received = request.nextUrl.searchParams.get("hmac");
  if (!received || !/^[\da-f]{64}$/i.test(received)) return false;
  const params = [...request.nextUrl.searchParams.entries()]
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([left], [right]) => left.localeCompare(right));
  const message = params.map(([key, value]) => `${key}=${value}`).join("&");
  const expected = createHmac("sha256", secret).update(message).digest();
  const actual = Buffer.from(received, "hex");
  return (
    expected.length === actual.length &&
    timingSafeEqual(expected, actual)
  );
}

async function exchangeShopifyCode(request: NextRequest, shop: string) {
  if (!verifyShopifyHmac(request, requiredEnv("SHOPIFY_API_SECRET"))) {
    throw new OAuthStateError("Shopify callback signature validation failed.");
  }
  const code = request.nextUrl.searchParams.get("code");
  if (!code) throw new OAuthExchangeError("Shopify did not return an authorization code.");

  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_id: requiredEnv("SHOPIFY_API_KEY"),
      client_secret: requiredEnv("SHOPIFY_API_SECRET"),
      code,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new OAuthExchangeError("Shopify token exchange failed.");
  }
  const payload = await response.json();
  const parsed = tokenResponseSchema.safeParse(payload);
  if (!parsed.success) throw new OAuthExchangeError("Shopify returned an invalid token response.");
  return parsed.data;
}

async function exchangeMetaCode(code: string) {
  const apiVersion = requiredEnv("META_API_VERSION");
  const params = new URLSearchParams({
    client_id: requiredEnv("META_APP_ID"),
    client_secret: requiredEnv("META_APP_SECRET"),
    redirect_uri: callbackUri("META"),
    code,
  });
  const shortResponse = await fetch(
    `https://graph.facebook.com/${apiVersion}/oauth/access_token?${params}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!shortResponse.ok) throw new OAuthExchangeError("Meta token exchange failed.");
  const shortToken = tokenResponseSchema.safeParse(await shortResponse.json());
  if (!shortToken.success) throw new OAuthExchangeError("Meta returned an invalid token response.");

  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: requiredEnv("META_APP_ID"),
    client_secret: requiredEnv("META_APP_SECRET"),
    fb_exchange_token: shortToken.data.access_token,
  });
  const longResponse = await fetch(
    `https://graph.facebook.com/${apiVersion}/oauth/access_token?${longParams}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!longResponse.ok) throw new OAuthExchangeError("Meta long-lived token exchange failed.");
  const longToken = tokenResponseSchema.safeParse(await longResponse.json());
  if (!longToken.success) throw new OAuthExchangeError("Meta returned an invalid long-lived token response.");
  return longToken.data;
}

async function exchangeGoogleCode(code: string) {
  const body = new URLSearchParams({
    client_id: requiredEnv("GOOGLE_ADS_CLIENT_ID"),
    client_secret: requiredEnv("GOOGLE_ADS_CLIENT_SECRET"),
    code,
    grant_type: "authorization_code",
    redirect_uri: callbackUri("GOOGLE_ADS"),
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new OAuthExchangeError("Google token exchange failed.");
  const parsed = tokenResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new OAuthExchangeError("Google returned an invalid token response.");
  return parsed.data;
}

function clearState(
  response: NextResponse,
  platform: Platform,
) {
  clearOAuthStateCookie(response, platform);
  return response;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform: slug } = await context.params;
  const platform = platformBySlug[slug];
  if (!platform) {
    return NextResponse.json({ error: "Unsupported integration." }, { status: 404 });
  }

  try {
    const state = verifyOAuthState(request, platform);
    const { userId } = await requireWorkspaceRole(
      state.workspaceId,
      MembershipRole.ADMIN,
    );
    if (userId !== state.userId) {
      throw new OAuthStateError("OAuth flow was started by a different user.");
    }
    const providerError = request.nextUrl.searchParams.get("error");
    if (providerError) throw new OAuthExchangeError("The provider denied authorization.");

    let shop: string | undefined;
    let tokens: z.infer<typeof tokenResponseSchema>;
    if (platform === "SHOPIFY") {
      const shopParam = request.nextUrl.searchParams.get("shop");
      if (
        !shopParam ||
        !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shopParam)
      ) {
        throw new OAuthExchangeError("Shopify returned an invalid shop domain.");
      }
      shop = shopParam.toLowerCase();
      tokens = await exchangeShopifyCode(request, shop);
    } else {
      const code = request.nextUrl.searchParams.get("code");
      if (!code) throw new OAuthExchangeError("The provider did not return an authorization code.");
      tokens =
        platform === "META"
          ? await exchangeMetaCode(code)
          : await exchangeGoogleCode(code);
    }

    const defaultScopes =
      platform === "META"
        ? ["ads_read", "ads_management", "business_management", "catalog_management"]
        : platform === "GOOGLE_ADS"
          ? ["https://www.googleapis.com/auth/adwords"]
          : requiredEnv("SHOPIFY_SCOPES").split(",").map((scope) => scope.trim());

    const integration = await storeCredential({
      workspaceId: state.workspaceId,
      platform,
      connectionKey: shop ?? `user:${state.userId}`,
      externalAccountId: shop,
      shopDomain: shop,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresInSeconds: tokens.expires_in,
      scopes: splitScopes(tokens.scope, defaultScopes),
    });

    try {
      await enqueueIntegrationSync(integration.id);
      await scheduleIntegrationSync(integration.id);
    } catch (error) {
      console.error("Integration connected but its initial sync could not be queued.", {
        integrationId: integration.id,
        message: error instanceof Error ? error.message : "Unknown queue error.",
      });
      const response = NextResponse.json(
        {
          error: "Integration connected, but sync could not be queued. Retry sync.",
          integrationId: integration.id,
        },
        { status: 503 },
      );
      return clearState(response, platform);
    }

    const response = NextResponse.json({
      connected: true,
      platform,
      integrationId: integration.id,
    });
    return clearState(response, platform);
  } catch (error) {
    if (
      error instanceof AuthorizationError ||
      error instanceof OAuthStateError ||
      error instanceof OAuthExchangeError
    ) {
      const status =
        error instanceof AuthorizationError
          ? error.status
          : error instanceof OAuthStateError
            ? 400
            : 502;
      const response = NextResponse.json({ error: error.message }, { status });
      return clearState(response, platform);
    }

    throw error;
  }
}
