"use server";

import { isDemoConnection } from "@/server/demo/guard";
import { getOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { env } from "@/server/env";
import { redirectUri } from "@/server/url";
import { saveAppCredentials } from "@/server/connect/env-writer";
import { googleAdsGet } from "@/connectors/google/client";
import { discover } from "@/connectors/google/discover";
import {
  friendlyGoogleError,
  normalizeCustomerId,
  sanitizeDetail,
  validateClientId,
  validateClientSecret,
  cleanClientId,
} from "./google-helpers";

type Fail = { ok: false; message: string; fix?: string; code?: string; detail?: string };

async function adminCtx() {
  const ctx = await getOrgContext();
  if (!ctx) return null;
  return hasRole(ctx.role, "ADMIN") ? ctx : null;
}
const NO_ADMIN: Fail = { ok: false, message: "Only an admin can connect Google.", code: "admin_only" };

function fail(e: unknown): Fail {
  const f = friendlyGoogleError(e);
  return { ok: false, message: f.title, fix: f.fix, code: f.code, detail: sanitizeDetail(e) };
}

/** Values the stepper shows (never includes secrets). */
export async function getGoogleSetupInfo(): Promise<{ redirectUri: string; hasApp: boolean; clientIdHint: string | null; loginCustomerId: string | null }> {
  const e = env();
  return {
    redirectUri: await redirectUri("google"),
    hasApp: !!(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET),
    clientIdHint: e.GOOGLE_CLIENT_ID ? `${e.GOOGLE_CLIENT_ID.slice(0, 8)}...apps.googleusercontent.com` : null,
    loginCustomerId: e.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? null,
  };
}

/**
 * Saves the Google Cloud OAuth client. `developerToken` is accepted only for old setups: Google retired
 * developer tokens on 2026-09-09, so it is optional and ignored when empty.
 */
export async function saveGoogleApp(input: {
  clientId: string;
  clientSecret: string;
  developerToken?: string;
  loginCustomerId?: string;
}): Promise<{ ok: true; message: string } | Fail> {
  const ctx = await adminCtx();
  if (!ctx) return NO_ADMIN;
  const idErr = validateClientId(input.clientId);
  if (idErr) return { ok: false, message: idErr, code: "bad_client_id" };
  const secErr = validateClientSecret(input.clientSecret);
  if (secErr) return { ok: false, message: secErr, code: "bad_client_secret" };
  const mcc = normalizeCustomerId(input.loginCustomerId ?? "");
  if (!mcc.ok) return { ok: false, message: mcc.message, code: "bad_mcc" };

  const values: Record<string, string> = {
    GOOGLE_CLIENT_ID: cleanClientId(input.clientId),
    GOOGLE_CLIENT_SECRET: input.clientSecret.trim(),
    GOOGLE_ADS_LOGIN_CUSTOMER_ID: mcc.value,
  };
  const dev = input.developerToken?.trim();
  if (dev) values.GOOGLE_ADS_DEVELOPER_TOKEN = dev;
  try {
    const r = await saveAppCredentials("google", values);
    if (!r.ok) return { ok: false, message: r.message };
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "google.app.saved", entity: "setup" });
    return { ok: true, message: "Saved." };
  } catch (e) {
    console.error("[google] saveGoogleApp failed", sanitizeDetail(e));
    return { ok: false, message: "Could not save these details. Please try again." };
  }
}

/** Cheap probe after OAuth: can this Google project reach real ad accounts? */
export async function checkGoogleDeveloperToken(): Promise<
  { ok: true; message: string; accountCount: number } | Fail
> {
  const ctx = await adminCtx();
  if (!ctx) return NO_ADMIN;
  const conn = await db.connection.findFirst({
    where: { orgId: ctx.orgId, platform: "GOOGLE" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!conn) return { ok: false, message: "Google is not connected yet.", fix: "Press Continue with Google first.", code: "not_connected" };
  try {
    const r = (await googleAdsGet(conn.id, "customers:listAccessibleCustomers")) as { resourceNames?: string[] };
    const n = r.resourceNames?.length ?? 0;
    return {
      ok: true,
      accountCount: n,
      message: n ? `Google lets us see ${n} ad account${n === 1 ? "" : "s"}.` : "Connected, but this Google user has no ad accounts.",
    };
  } catch (e) {
    return fail(e);
  }
}

export interface GoogleSummary {
  connected: boolean;
  email: string | null;
  needsReconnect: boolean;
  adAccounts: { id: string; externalId: string; name: string; currency: string; isPrimary: boolean }[];
  merchantCenters: { id: string; externalId: string }[];
}

/** Live discovery summary for the final step. Optionally re-runs discovery. */
export async function getGoogleSummary(opts: { rediscover?: boolean } = {}): Promise<GoogleSummary | Fail> {
  const ctx = await adminCtx();
  if (!ctx) return NO_ADMIN;
  const conn = await db.connection.findFirst({ where: { orgId: ctx.orgId, platform: "GOOGLE" }, orderBy: { createdAt: "desc" } });
  if (!conn || isDemoConnection(conn)) return { connected: false, email: null, needsReconnect: false, adAccounts: [], merchantCenters: [] };
  if (opts.rediscover) {
    try {
      await discover(conn.id);
    } catch (e) {
      return fail(e);
    }
  }
  const [accts, cats] = await Promise.all([
    db.adAccount.findMany({
      where: { orgId: ctx.orgId, platform: "GOOGLE", isMcc: false },
      orderBy: { name: "asc" },
      select: { id: true, externalId: true, name: true, currency: true, isPrimary: true },
    }),
    db.catalog.findMany({ where: { connectionId: conn.id, platform: "GOOGLE" }, select: { id: true, externalId: true } }),
  ]);
  return {
    connected: true,
    email: conn.displayName,
    needsReconnect: conn.status === "NEEDS_REAUTH",
    adAccounts: accts,
    merchantCenters: cats,
  };
}

/** Picks the one Google Ads account the dashboard should use by default. */
export async function chooseGooglePrimary(adAccountId: string): Promise<{ ok: true } | Fail> {
  const ctx = await adminCtx();
  if (!ctx) return NO_ADMIN;
  const acct = await db.adAccount.findFirst({ where: { id: adAccountId, orgId: ctx.orgId, platform: "GOOGLE", isMcc: false } });
  if (!acct) return { ok: false, message: "That ad account was not found." };
  await db.$transaction([
    db.adAccount.updateMany({ where: { orgId: ctx.orgId, platform: "GOOGLE", isPrimary: true }, data: { isPrimary: false } }),
    db.adAccount.update({ where: { id: acct.id }, data: { isPrimary: true, isEnabled: true } }),
  ]);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "google.primary.chosen", entity: "adAccount", entityId: acct.id });
  return { ok: true };
}

/** Optional manager (MCC) id, only needed when the ad account is reached through a manager account. */
export async function saveGoogleManagerId(loginCustomerId: string): Promise<{ ok: true; message: string } | Fail> {
  const ctx = await adminCtx();
  if (!ctx) return NO_ADMIN;
  const mcc = normalizeCustomerId(loginCustomerId);
  if (!mcc.ok) return { ok: false, message: mcc.message, code: "bad_mcc" };
  if (!mcc.value) return { ok: true, message: "No manager account. That is fine for most stores." };
  const r = await saveAppCredentials("google", { GOOGLE_ADS_LOGIN_CUSTOMER_ID: mcc.value });
  return r.ok ? { ok: true, message: "Manager account saved." } : { ok: false, message: r.message };
}
