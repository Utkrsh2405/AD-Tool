import type { Platform } from "@prisma/client";
import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import { getPlatformSetupStatus } from "@/server/setup-status";

export type HubState = "not_connected" | "connected" | "needs_reconnect" | "demo" | "error";
export type Slug = "shopify" | "meta" | "google";

export interface HubPlatformStatus {
  platform: Platform;
  connectionId: string | null;
  slug: Slug;
  state: HubState;
  displayName: string | null;
  accounts: string;
  lastSyncedAt: string | null;
  oauthReady: boolean;
  hasCredentials: boolean;
}

const SLUGS: Record<Platform, Slug> = { SHOPIFY: "shopify", META: "meta", GOOGLE: "google" };

export async function getConnectHubStatus(orgId: string): Promise<{ platforms: HubPlatformStatus[]; hasDemo: boolean; hasRealShopify: boolean }> {
  const [conns, accounts] = await Promise.all([
    db.connection.findMany({ where: { orgId }, select: { id: true, platform: true, status: true, displayName: true, config: true }, orderBy: { createdAt: "asc" } }),
    db.adAccount.findMany({ where: { orgId }, select: { platform: true } }),
  ]);
  const setup = await getPlatformSetupStatus();
  const creds = { SHOPIFY: setup.shopify.oauth, META: setup.meta.oauth, GOOGLE: setup.google.oauth };
  const platforms: HubPlatformStatus[] = [];
  for (const platform of ["SHOPIFY", "META", "GOOGLE"] as const) {
    const mine = conns.filter((c) => c.platform === platform);
    // A real connection wins over a demo one.
    const c = mine.find((x) => !isDemoConnection(x)) ?? mine[0];
    let state: HubState = "not_connected";
    if (c) {
      if (isDemoConnection(c)) state = "demo";
      else if (c.status === "ACTIVE") state = "connected";
      else if (c.status === "NEEDS_REAUTH" || c.status === "REVOKED") state = "needs_reconnect";
      else if (c.status === "PENDING") state = "not_connected";
      else state = "error";
    }
    const last = c
      ? await db.syncRun.findFirst({ where: { orgId, connectionId: c.id, status: "SUCCESS" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } })
      : null;
    const n = accounts.filter((a) => a.platform === platform).length;
    platforms.push({
      platform,
      connectionId: c?.id ?? null,
      slug: SLUGS[platform],
      state,
      displayName: c?.displayName ?? null,
      accounts: platform === "SHOPIFY" ? (c?.displayName ?? "") : n ? `${n} ad account${n === 1 ? "" : "s"}` : "",
      lastSyncedAt: last?.finishedAt?.toISOString() ?? null,
      oauthReady: creds[platform],
      hasCredentials: creds[platform],
    });
  }
  return {
    platforms,
    hasDemo: conns.some((c) => isDemoConnection(c)),
    hasRealShopify: conns.some((c) => c.platform === "SHOPIFY" && c.status === "ACTIVE" && !isDemoConnection(c)),
  };
}
