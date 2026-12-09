import type { Connection, ConnectionStatus, Platform, Prisma } from "@prisma/client";
import { db } from "../db";
import { activeKeyId, decrypt, encrypt } from "../crypto/vault";
import * as metaOauth from "@/connectors/meta/oauth";
import * as googleOauth from "@/connectors/google/oauth";
import { exchangeClientCredentials } from "@/connectors/shopify/client-credentials";
import { needsRenewal } from "@/server/connect/shopify-helpers";

export interface UpsertConnectionInput {
  orgId: string;
  platform: Platform;
  externalId: string; // shop domain / FB user id / Google user id
  displayName?: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  scopes?: string[];
  config?: Prisma.InputJsonValue;
  connectedById?: string;
}

/** Create or re-authorise a connection. Tokens are encrypted before they touch the DB. */
export async function upsertConnection(i: UpsertConnectionInput): Promise<Connection> {
  const data = {
    status: "ACTIVE" as ConnectionStatus,
    displayName: i.displayName,
    scopes: i.scopes ?? [],
    accessTokenEnc: encrypt(i.accessToken),
    refreshTokenEnc: i.refreshToken ? encrypt(i.refreshToken) : null,
    encKeyId: activeKeyId(),
    expiresAt: i.expiresAt ?? null,
    lastRefreshedAt: new Date(),
    lastError: null,
    config: i.config,
    connectedById: i.connectedById,
  };
  return db.connection.upsert({
    where: { orgId_platform_externalId: { orgId: i.orgId, platform: i.platform, externalId: i.externalId } },
    create: { orgId: i.orgId, platform: i.platform, externalId: i.externalId, ...data },
    update: data,
  });
}

export async function markConnection(id: string, status: ConnectionStatus, error?: string) {
  await db.connection.update({ where: { id }, data: { status, lastError: error ?? null } });
}

export interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

export async function getTokens(connectionId: string): Promise<Tokens> {
  const c = await db.connection.findUniqueOrThrow({ where: { id: connectionId } });
  return {
    accessToken: decrypt(c.accessTokenEnc),
    refreshToken: c.refreshTokenEnc ? decrypt(c.refreshTokenEnc) : null,
    expiresAt: c.expiresAt,
  };
}

const REFRESH_WINDOW_MS = 5 * 60_000;

/**
 * Returns a usable access token, refreshing first when it expires within 5 minutes.
 * Shopify offline tokens never expire. A failed refresh flips the connection to
 * NEEDS_REAUTH so the UI can show a one-click "Reconnect".
 */
export async function getValidAccessToken(connectionId: string): Promise<string> {
  const c = await db.connection.findUniqueOrThrow({ where: { id: connectionId } });
  const tokens = await getTokens(connectionId);
  if (c.platform === "SHOPIFY") return renewShopifyIfNeeded(c, tokens.accessToken);
  const expiring = c.expiresAt && c.expiresAt.getTime() - Date.now() < REFRESH_WINDOW_MS;
  if (!expiring) return tokens.accessToken;

  try {
    const next =
      c.platform === "GOOGLE"
        ? await googleOauth.refreshAccessToken(tokens)
        : await metaOauth.refreshAccessToken(tokens);
    await db.connection.update({
      where: { id: connectionId },
      data: {
        accessTokenEnc: encrypt(next.accessToken),
        refreshTokenEnc: next.refreshToken ? encrypt(next.refreshToken) : c.refreshTokenEnc,
        encKeyId: activeKeyId(),
        expiresAt: next.expiresAt ?? null,
        lastRefreshedAt: new Date(),
        status: "ACTIVE",
        lastError: null,
      },
    });
    return next.accessToken;
  } catch (e) {
    await markConnection(connectionId, "NEEDS_REAUTH", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Shopify client-credentials tokens last 24h: renew from the encrypted client id/secret kept in config. */
async function renewShopifyIfNeeded(c: Connection, current: string): Promise<string> {
  const cfg = (c.config ?? {}) as { cc?: { idEnc?: string; secretEnc?: string } };
  if (!needsRenewal(c.expiresAt) || !cfg.cc?.idEnc || !cfg.cc.secretEnc || !c.externalId) return current;
  try {
    const t = await exchangeClientCredentials(c.externalId, decrypt(cfg.cc.idEnc), decrypt(cfg.cc.secretEnc));
    await db.connection.update({
      where: { id: c.id },
      data: { accessTokenEnc: encrypt(t.accessToken), encKeyId: activeKeyId(), expiresAt: t.expiresAt, lastRefreshedAt: new Date(), status: "ACTIVE", lastError: null },
    });
    return t.accessToken;
  } catch (e) {
    await markConnection(c.id, "NEEDS_REAUTH", e instanceof Error ? e.message : "Token renewal failed");
    throw e;
  }
}
