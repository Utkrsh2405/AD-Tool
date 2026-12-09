"use server";
import { getAppOrigin } from "@/server/url";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { upsertConnection, markConnection } from "@/server/connections/store";
import { enqueueSync } from "@/server/queues";
import { checkRedis } from "@/server/setup-status";
import { discoverFor } from "@/connectors/registry";
import { inspectMetaToken } from "@/connectors/meta/manual";
import { logAudit } from "@/server/audit";
import { env } from "@/server/env";
import { saveAppCredentials } from "@/server/connect/env-writer";
import {
  diffPermissions,
  isUsableStatus,
  accountStatusLabel,
  looksLikeMetaToken,
  redirectUriFor,
  META_APP_ID_RE,
  META_APP_SECRET_RE,
} from "@/server/connect/meta-helpers";

export interface MetaFound {
  accounts: { id: string; name: string; currency: string; status: string; usable: boolean }[];
  pixels: number;
  catalogs: number;
  missingPermissions: string[];
  permissionNotes: string[];
}

export interface MetaResult {
  ok: boolean;
  message: string;
  technical?: string;
  found?: MetaFound;
  connectionId?: string;
  syncRunId?: string;
  queued?: boolean;
}

const fail = (message: string, technical?: string): MetaResult => ({ ok: false, message, technical });

async function adminCtx() {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, "ADMIN") ? ctx : null;
}

function toFound(i: Awaited<ReturnType<typeof inspectMetaToken>>): MetaFound {
  const d = diffPermissions(i.granted);
  return {
    accounts: i.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      currency: a.currency,
      status: accountStatusLabel(a.status),
      usable: isUsableStatus(a.status),
    })),
    pixels: 0,
    catalogs: 0,
    missingPermissions: d.missing,
    permissionNotes: d.explanations,
  };
}

/** Step check: read-only, nothing is saved. The token is never returned or logged. */
export async function checkMetaToken(token: string): Promise<MetaResult> {
  if (!(await adminCtx())) return fail("Only an admin can connect accounts.");
  const t = (token ?? "").trim();
  if (!looksLikeMetaToken(t)) return fail("That does not look like a full token. Copy all of it. It is a long string, usually starting with EAA.");
  const i = await inspectMetaToken(t);
  if (!i.ok) return fail(i.message ?? "Meta did not accept this token.", i.technical);
  const found = toFound(i);
  if (diffPermissions(i.granted).blocking)
    return { ...fail("This token cannot read ad data. Generate it again and tick ads_read."), found };
  if (!found.accounts.length)
    return {
      ...fail("The token works, but no ad account is attached to it. In Business Settings, open the system user, click Add assets, pick your ad account and give it full control."),
      found,
    };
  if (!found.accounts.some((a) => a.usable))
    return { ...fail("Your ad accounts are disabled or closed in Meta, so there is nothing to read."), found };
  const n = found.accounts.length;
  const names = found.accounts.slice(0, 3).map((a) => `${a.name} (${a.currency})`).join(", ");
  return { ok: true, message: `Found ${n} ad account${n > 1 ? "s" : ""}: ${names}${n > 3 ? "..." : ""}`, found };
}

async function setPrimary(orgId: string, adAccountExternalId: string) {
  const acc = await db.adAccount.findFirst({ where: { orgId, platform: "META", externalId: adAccountExternalId } });
  if (!acc) throw new Error("not found");
  await db.$transaction([
    db.adAccount.updateMany({ where: { orgId, platform: "META", isPrimary: true }, data: { isPrimary: false } }),
    db.adAccount.update({ where: { id: acc.id }, data: { isPrimary: true } }),
  ]);
}

/** Save the connection, discover pixels and catalogs, queue the first sync. */
export async function connectMeta(input: { token: string; primaryAdAccountId?: string }): Promise<MetaResult> {
  const ctx = await adminCtx();
  if (!ctx) return fail("Only an admin can connect accounts.");
  const token = (input.token ?? "").trim();
  const i = await inspectMetaToken(token);
  if (!i.ok || !i.userId) return fail(i.message ?? "Meta did not accept this token.", i.technical);
  if (diffPermissions(i.granted).blocking) return fail("This token cannot read ad data. Generate it again and tick ads_read.");
  let connectionId: string | undefined;
  try {
    const conn = await upsertConnection({
      orgId: ctx.orgId,
      platform: "META",
      externalId: i.userId,
      displayName: i.userName ?? "Meta account",
      accessToken: token,
      expiresAt: i.expiresAt,
      scopes: i.granted,
      config: { manual: true },
      connectedById: ctx.userId,
    });
    connectionId = conn.id;
    await discoverFor("META")(conn.id);
    if (input.primaryAdAccountId) await setPrimary(ctx.orgId, input.primaryAdAccountId).catch(() => undefined);
    const run = await db.syncRun.create({
      data: { orgId: ctx.orgId, platform: "META", connectionId: conn.id, kind: "BACKFILL", status: "QUEUED" },
    });
    let queued = false;
    if (await checkRedis()) {
      try {
        await enqueueSync("META", { connectionId: conn.id, orgId: ctx.orgId, kind: "BACKFILL", syncRunId: run.id, days: 90 });
        queued = true;
      } catch {
        /* worker down: the connection stays saved */
      }
    }
    const [pixels, catalogs] = await Promise.all([
      db.adAccount.count({ where: { connectionId: conn.id, pixelId: { not: null } } }),
      db.catalog.count({ where: { connectionId: conn.id } }),
    ]);
    await logAudit({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "connection.manual_connect",
      entity: "Connection",
      entityId: conn.id,
      after: { platform: "META", guided: true },
    });
    for (const p of ["/onboarding", "/settings/connections", "/settings/setup", "/overview"]) revalidatePath(p);
    return {
      ok: true,
      connectionId: conn.id,
      syncRunId: run.id,
      queued,
      found: { ...toFound(i), pixels, catalogs },
      message: queued ? "Meta connected. Your first sync has started." : "Saved. Start the worker to begin syncing.",
    };
  } catch (e) {
    console.error("[connect] meta guided failed", e instanceof Error ? e.message : "unknown");
    if (connectionId) await markConnection(connectionId, "ERROR", "Setup did not finish").catch(() => undefined);
    return fail("Setup hit a problem after the token was checked. Please try again.");
  }
}

export async function chooseMetaPrimary(adAccountId: string): Promise<MetaResult> {
  const ctx = await adminCtx();
  if (!ctx) return fail("Only an admin can change this.");
  try {
    await setPrimary(ctx.orgId, adAccountId);
    revalidatePath("/settings/connections");
    return { ok: true, message: "Main ad account updated." };
  } catch {
    return fail("We could not find that ad account.");
  }
}

/** Advanced: save App ID and Secret for the one-click Facebook sign-in. Dev/local only (env-writer enforces). */
export async function saveMetaApp(input: { appId: string; appSecret: string }): Promise<MetaResult> {
  if (!(await adminCtx())) return fail("Only an admin can change this.");
  const appId = (input.appId ?? "").trim();
  const appSecret = (input.appSecret ?? "").trim();
  if (!META_APP_ID_RE.test(appId)) return fail("The App ID is a number of about 15 digits, shown at the top of your app dashboard.");
  if (!META_APP_SECRET_RE.test(appSecret)) return fail("The App Secret is 32 letters and numbers. In App settings > Basic, click Show next to App Secret.");
  const r = await saveAppCredentials("meta", { META_APP_ID: appId, META_APP_SECRET: appSecret });
  return r.ok ? { ok: true, message: "Saved. Now continue with Facebook." } : { ok: false, message: r.message };
}

export async function getMetaRedirectUri(): Promise<string> {
  await requireOrgContext();
  return redirectUriFor(await getAppOrigin());
}
