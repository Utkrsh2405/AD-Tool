import { db } from "@/server/db";
import { metaGet, metaGetAll } from "./client";

interface RawAccount {
  id: string;
  account_id: string;
  name?: string;
  currency?: string;
  timezone_name?: string;
  account_status?: number;
}

const ACTIVE_STATUS = 1;
const MAX_ACCOUNTS = 25;

/** Most recent 30d spend for an account (0 on any failure; only used to rank candidates). */
async function recentSpend(connectionId: string, act: string): Promise<number> {
  try {
    const r = await metaGet<{ data?: { spend?: string }[] }>(connectionId, `/${act}/insights`, {
      fields: "spend",
      date_preset: "last_30d",
    });
    return Number(r.data?.[0]?.spend ?? 0);
  } catch {
    return 0;
  }
}

async function pickPrimary(connectionId: string, accounts: RawAccount[]): Promise<string | null> {
  const enabled = accounts.filter((a) => a.account_status === ACTIVE_STATUS);
  const pool = enabled.length ? enabled : accounts;
  if (!pool.length) return null;
  const inr = pool.filter((a) => a.currency === "INR");
  const cands = inr.length ? inr : pool;
  if (cands.length === 1) return cands[0].id;
  const spends = await Promise.all(cands.slice(0, 10).map(async (a) => [a.id, await recentSpend(connectionId, a.id)] as const));
  const best = spends.sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : cands[0].id;
}

export async function discover(connectionId: string): Promise<void> {
  const conn = await db.connection.findUniqueOrThrow({ where: { id: connectionId } });
  const acctFields = { fields: "id,account_id,name,currency,timezone_name,account_status" };
  let accounts = await metaGetAll<RawAccount>(connectionId, "/me/adaccounts", acctFields).catch(() => [] as RawAccount[]);
  // System User tokens list their assets here instead of /me/adaccounts.
  if (!accounts.length) accounts = await metaGetAll<RawAccount>(connectionId, "/me/assigned_ad_accounts", acctFields).catch(() => []);

  // Owned pages are user-level; only assign when unambiguous.
  const pages = await metaGetAll<{ id: string }>(connectionId, "/me/accounts", { fields: "id" }).catch(() => []);
  const pageId = pages.length === 1 ? pages[0].id : undefined;

  const existingPrimary = await db.adAccount.findFirst({
    where: { orgId: conn.orgId, platform: "META", isPrimary: true },
    select: { id: true },
  });
  const primaryExt = existingPrimary ? null : await pickPrimary(connectionId, accounts);

  for (const a of accounts) {
    const pixels = accounts.indexOf(a) < MAX_ACCOUNTS
      ? await metaGetAll<{ id: string }>(connectionId, `/${a.id}/adspixels`, { fields: "id" }).catch(() => [])
      : [];
    const pixelId = pixels.length === 1 ? pixels[0].id : undefined;
    const common = {
      name: a.name ?? a.id,
      currency: a.currency ?? "INR",
      timezone: a.timezone_name ?? null,
      isEnabled: a.account_status === ACTIVE_STATUS,
      ...(pixelId ? { pixelId } : {}),
      ...(pageId ? { pageId } : {}),
    };
    await db.adAccount.upsert({
      where: { platform_externalId: { platform: "META", externalId: a.id } },
      create: { orgId: conn.orgId, connectionId, platform: "META", externalId: a.id, isPrimary: a.id === primaryExt, ...common },
      update: { connectionId, ...common, ...(a.id === primaryExt ? { isPrimary: true } : {}) },
    });
  }

  await discoverCatalogs(connectionId);
}

async function discoverCatalogs(connectionId: string) {
  const businesses = await metaGetAll<{ id: string }>(connectionId, "/me/businesses", { fields: "id" }).catch(() => []);
  const hasPrimary = await db.catalog.findFirst({ where: { connectionId, platform: "META", isPrimary: true } });
  let first = !hasPrimary;
  for (const b of businesses) {
    const cats = await metaGetAll<{ id: string; name?: string }>(connectionId, `/${b.id}/owned_product_catalogs`, {
      fields: "id,name",
    }).catch(() => []);
    for (const c of cats) {
      await db.catalog.upsert({
        where: { platform_externalId: { platform: "META", externalId: c.id } },
        create: { connectionId, platform: "META", externalId: c.id, name: c.name ?? c.id, isPrimary: first },
        update: { connectionId, name: c.name ?? c.id },
      });
      first = false;
    }
  }
}
