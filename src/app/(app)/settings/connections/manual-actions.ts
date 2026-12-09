"use server";
import { revalidatePath } from "next/cache";
import type { Platform } from "@prisma/client";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { upsertConnection, markConnection, getTokens } from "@/server/connections/store";
import { enqueueSync } from "@/server/queues";
import { checkRedis } from "@/server/setup-status";
import { discoverFor } from "@/connectors/registry";
import { parseShopInput, validateShopifyToken } from "@/connectors/shopify/manual";
import { validateMetaToken } from "@/connectors/meta/manual";
import { logAudit } from "@/server/audit";

export interface ActionResult {
  ok: boolean;
  message: string;
  warning?: string;
}

const fail = (message: string): ActionResult => ({ ok: false, message });

function refresh() {
  for (const p of ["/onboarding", "/settings/connections", "/settings/setup", "/overview"]) revalidatePath(p);
}

/** Discover accounts, then queue a 90-day backfill. A down Redis must never lose the saved connection. */
async function startSync(orgId: string, platform: Platform, connectionId: string): Promise<{ queued: boolean }> {
  await discoverFor(platform)(connectionId);
  const run = await db.syncRun.create({ data: { orgId, platform, connectionId, kind: "BACKFILL", status: "QUEUED" } });
  if (!(await checkRedis())) return { queued: false };
  try {
    await enqueueSync(platform, { connectionId, orgId, kind: "BACKFILL", syncRunId: run.id, days: 90 });
    return { queued: true };
  } catch {
    return { queued: false };
  }
}

const SAVED_NO_WORKER = "Saved. Start the worker to begin syncing.";

/** Connect Shopify with a custom-app Admin API token. The token is never logged or returned. */
export async function connectShopifyManual(input: { shop: string; token: string }): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return fail("Only an admin can connect accounts.");
  const shop = parseShopInput(input.shop ?? "");
  if (!shop) return fail("That store name does not look right. Use just the first part, like yourstore.");
  const token = (input.token ?? "").trim();
  if (token.length < 20) return fail("Paste the full Admin API access token (starts with shpat_).");

  const check = await validateShopifyToken(shop, token);
  if (!check.ok) return fail(check.message ?? "Shopify rejected this token.");

  let connId: string | undefined;
  try {
    const conn = await upsertConnection({
      orgId: ctx.orgId,
      platform: "SHOPIFY",
      externalId: shop,
      displayName: check.shopName ? `${check.shopName} (${shop})` : shop,
      accessToken: token,
      scopes: check.scopes,
      config: { manual: true },
      connectedById: ctx.userId,
    });
    connId = conn.id;
    const r = await startSync(ctx.orgId, "SHOPIFY", conn.id);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "connection.manual_connect", entity: "Connection", entityId: conn.id, after: { platform: "SHOPIFY", manual: true } });
    refresh();
    return { ok: true, message: r.queued ? `Connected ${check.shopName ?? shop}. Your orders are syncing now.` : SAVED_NO_WORKER };
  } catch (e) {
    console.error("[connect] shopify manual failed", e instanceof Error ? e.message : "unknown");
    if (connId) await markConnection(connId, "ERROR", "Setup did not finish").catch(() => undefined);
    return fail("We saved nothing because setup hit a problem. Please try again.");
  }
}

/** Connect Meta with a System User / long-lived token. */
export async function connectMetaManual(input: { token: string }): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return fail("Only an admin can connect accounts.");
  const token = (input.token ?? "").trim();
  if (token.length < 20) return fail("Paste the full access token from Meta Business Settings.");

  const check = await validateMetaToken(token);
  if (!check.ok || !check.userId) return fail(check.message ?? "Meta rejected this token.");
  try {
    const conn = await upsertConnection({
      orgId: ctx.orgId,
      platform: "META",
      externalId: check.userId,
      displayName: check.name ?? "Meta account",
      accessToken: token,
      expiresAt: check.expiresAt ?? null,
      scopes: check.scopes,
      config: { manual: true },
      connectedById: ctx.userId,
    });
    const r = await startSync(ctx.orgId, "META", conn.id);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "connection.manual_connect", entity: "Connection", entityId: conn.id, after: { platform: "META", manual: true } });
    refresh();
    return {
      ok: true,
      warning: check.warning,
      message: r.queued ? "Meta connected. Your ad spend is syncing now." : SAVED_NO_WORKER,
    };
  } catch (e) {
    console.error("[connect] meta manual failed", e instanceof Error ? e.message : "unknown");
    return fail("Setup hit a problem after the token was checked. Please try again.");
  }
}

/** Cheap read-only call proving the stored credentials still work. */
export async function testConnection(connectionId: string): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  const conn = await db.connection.findFirst({ where: { id: connectionId, orgId: ctx.orgId }, select: { id: true, platform: true, externalId: true, config: true } });
  if (!conn) return fail("Connection not found.");
  if ((conn.config as { demo?: boolean } | null)?.demo) return { ok: true, message: "Demo mode: sample data, nothing to test." };
  try {
    const { accessToken } = await getTokens(conn.id);
    if (conn.platform === "SHOPIFY") {
      const c = await validateShopifyToken(conn.externalId ?? "", accessToken);
      return c.ok ? { ok: true, message: `Shopify is working (${c.shopName ?? conn.externalId}).` } : fail(c.message ?? "Shopify check failed.");
    }
    if (conn.platform === "META") {
      const c = await validateMetaToken(accessToken);
      return c.ok ? { ok: true, message: "Meta is working.", warning: c.warning } : fail(c.message ?? "Meta check failed.");
    }
    return { ok: true, message: "Google credentials are stored. Sync status shows if they work." };
  } catch {
    return fail("Could not run the check. Try again in a moment.");
  }
}
