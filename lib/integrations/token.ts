import { Platform } from "@prisma/client";
import { z } from "zod";
import { decryptCredential, encryptCredential } from "@/lib/credentials";
import { prisma } from "@/lib/prisma";

const refreshedTokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
});

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured.`);
  return value;
}

async function exchangeRefreshToken(
  platform: Platform,
  refreshToken: string,
  shopDomain: string | null,
) {
  let response: Response;

  if (platform === "SHOPIFY") {
    if (!shopDomain) throw new Error("Shopify integration is missing its shop domain.");
    response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: requiredEnv("SHOPIFY_API_KEY"),
        client_secret: requiredEnv("SHOPIFY_API_SECRET"),
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } else if (platform === "META") {
    const params = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: requiredEnv("META_APP_ID"),
      client_secret: requiredEnv("META_APP_SECRET"),
      fb_exchange_token: refreshToken,
    });
    response = await fetch(
      `https://graph.facebook.com/${requiredEnv("META_API_VERSION")}/oauth/access_token?${params}`,
      { signal: AbortSignal.timeout(15_000) },
    );
  } else {
    const body = new URLSearchParams({
      client_id: requiredEnv("GOOGLE_ADS_CLIENT_ID"),
      client_secret: requiredEnv("GOOGLE_ADS_CLIENT_SECRET"),
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  }

  if (!response.ok) {
    throw new Error(`${platform} access token refresh failed; reconnect the integration.`);
  }
  const parsed = refreshedTokenSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error(`${platform} returned an invalid token refresh response.`);
  }
  return parsed.data;
}

export async function getAccessToken(integrationId: string) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
    select: {
      id: true,
      platform: true,
      status: true,
      shopDomain: true,
      accessTokenCiphertext: true,
      refreshTokenCiphertext: true,
      tokenExpiresAt: true,
    },
  });
  if (!integration || integration.status !== "CONNECTED") {
    throw new Error("Integration is not connected.");
  }
  if (!integration.accessTokenCiphertext) {
    throw new Error("Integration is missing an access token.");
  }

  if (
    !integration.tokenExpiresAt ||
    integration.tokenExpiresAt.getTime() > Date.now() + 5 * 60 * 1000
  ) {
    return decryptCredential(integration.accessTokenCiphertext);
  }
  const refreshCiphertext =
    integration.refreshTokenCiphertext ??
    (integration.platform === "META" ? integration.accessTokenCiphertext : null);
  if (!refreshCiphertext) {
    throw new Error("Integration token expired; reconnect the integration.");
  }

  const refreshed = await exchangeRefreshToken(
    integration.platform,
    decryptCredential(refreshCiphertext),
    integration.shopDomain,
  );
  const encryptedAccess = encryptCredential(refreshed.access_token);
  const encryptedRefresh = refreshed.refresh_token
    ? encryptCredential(refreshed.refresh_token)
    : undefined;

  await prisma.integration.update({
    where: { id: integration.id },
    data: {
      accessTokenCiphertext: encryptedAccess.ciphertext,
      refreshTokenCiphertext:
        encryptedRefresh?.ciphertext ?? integration.refreshTokenCiphertext,
      encryptionKeyVersion: encryptedAccess.keyVersion,
      tokenExpiresAt: refreshed.expires_in
        ? new Date(Date.now() + refreshed.expires_in * 1000)
        : null,
    },
  });
  return refreshed.access_token;
}
