import type { Platform, Prisma } from "@prisma/client";
import { encryptCredential } from "@/lib/credentials";
import { prisma } from "@/lib/prisma";

type StoreCredentialInput = {
  workspaceId: string;
  platform: Platform;
  connectionKey: string;
  externalAccountId?: string;
  shopDomain?: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds?: number;
  scopes: string[];
};

export async function storeCredential(input: StoreCredentialInput) {
  const unique = {
    workspaceId_platform_connectionKey: {
      workspaceId: input.workspaceId,
      platform: input.platform,
      connectionKey: input.connectionKey,
    },
  };
  const existing = await prisma.integration.findUnique({ where: unique });
  const access = encryptCredential(input.accessToken);
  const refresh = input.refreshToken
    ? encryptCredential(input.refreshToken)
    : undefined;
  const tokenExpiresAt =
    input.expiresInSeconds && input.expiresInSeconds > 0
      ? new Date(Date.now() + input.expiresInSeconds * 1000)
      : null;

  const common: Prisma.IntegrationUpdateInput = {
    externalAccountId: input.externalAccountId,
    shopDomain: input.shopDomain,
    status: "CONNECTED",
    accessTokenCiphertext: access.ciphertext,
    encryptionKeyVersion: access.keyVersion,
    scopes: input.scopes,
    tokenExpiresAt,
  };
  if (refresh) common.refreshTokenCiphertext = refresh.ciphertext;
  else if (!existing?.refreshTokenCiphertext) {
    common.refreshTokenCiphertext = null;
  }

  return prisma.integration.upsert({
    where: unique,
    create: {
      workspaceId: input.workspaceId,
      platform: input.platform,
      connectionKey: input.connectionKey,
      externalAccountId: input.externalAccountId,
      shopDomain: input.shopDomain,
      status: "CONNECTED",
      accessTokenCiphertext: access.ciphertext,
      refreshTokenCiphertext: refresh?.ciphertext,
      encryptionKeyVersion: access.keyVersion,
      scopes: input.scopes,
      tokenExpiresAt,
    },
    update: common,
  });
}
