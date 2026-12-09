import { db } from "@/server/db";
import { RateLimitError } from "@/lib/rate-limit";
import { AuthError, digits, googleAdsGet, googleAdsSearch, pick, str, type GoogleRow } from "./client";
import { listMerchantAccounts } from "./merchant";

interface Found {
  id: string;
  name: string;
  currency: string;
  timezone?: string;
  isMcc: boolean;
  enabled: boolean;
  parentMccId?: string;
}

const fromCustomer = (r: GoogleRow, p: string): Found => ({
  id: digits(str(pick(r, `${p}.id`)) ?? ""),
  name: str(pick(r, `${p}.descriptiveName`)) ?? "Google Ads account",
  currency: str(pick(r, `${p}.currencyCode`)) ?? "INR",
  timezone: str(pick(r, `${p}.timeZone`)),
  isMcc: pick(r, `${p}.manager`) === true,
  enabled: str(pick(r, `${p}.status`)) === "ENABLED",
});

/** Merchant API accounts list. Scope/registration problems are non-fatal for discovery. */
async function merchantIds(connectionId: string): Promise<string[]> {
  try {
    return (await listMerchantAccounts(connectionId)).map((a) => a.id);
  } catch (e) {
    if (e instanceof AuthError || e instanceof RateLimitError) throw e;
    return [];
  }
}

export async function discover(connectionId: string): Promise<void> {
  const conn = await db.connection.findUniqueOrThrow({ where: { id: connectionId } });
  const list = (await googleAdsGet(connectionId, "customers:listAccessibleCustomers")) as { resourceNames?: string[] };
  const accessible = (list.resourceNames ?? []).map((n) => digits(n));

  const found = new Map<string, Found>();
  for (const id of accessible) {
    let self: Found;
    try {
      const rows = await googleAdsSearch(
        connectionId,
        id,
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager, customer.status FROM customer",
      );
      if (!rows[0]) continue;
      self = fromCustomer(rows[0], "customer");
    } catch (e) {
      if (e instanceof AuthError || e instanceof RateLimitError) throw e;
      continue; // cancelled / inaccessible customer
    }
    if (!self.id) continue;
    if (!self.isMcc) {
      if (!found.has(self.id)) found.set(self.id, self);
      continue;
    }
    found.set(self.id, self);
    try {
      const kids = await googleAdsSearch(
        connectionId,
        self.id,
        "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager, customer_client.status, customer_client.level FROM customer_client WHERE customer_client.level <= 1 AND customer_client.manager = false AND customer_client.status = 'ENABLED'",
        { loginCustomerId: self.id },
      );
      for (const k of kids) {
        const c = fromCustomer(k, "customerClient");
        if (c.id) found.set(c.id, { ...c, parentMccId: self.id }); // MCC link wins over direct access
      }
    } catch (e) {
      if (e instanceof AuthError || e instanceof RateLimitError) throw e;
    }
  }

  for (const f of found.values()) {
    const common = {
      name: f.name,
      currency: f.currency,
      timezone: f.timezone ?? null,
      isMcc: f.isMcc,
      parentMccId: f.parentMccId ?? null,
    };
    await db.adAccount.upsert({
      where: { platform_externalId: { platform: "GOOGLE", externalId: f.id } },
      // Managers hold no spend themselves; their children carry it.
      create: { orgId: conn.orgId, connectionId, platform: "GOOGLE", externalId: f.id, isEnabled: !f.isMcc && f.enabled, ...common },
      update: { connectionId, ...common },
    });
  }

  const mine = await db.adAccount.findMany({ where: { connectionId, platform: "GOOGLE", isEnabled: true, isMcc: false } });
  const hasPrimary = await db.adAccount.count({ where: { orgId: conn.orgId, platform: "GOOGLE", isPrimary: true } });
  if (!hasPrimary) {
    const inr = mine.filter((a) => a.currency === "INR");
    const pool = inr.length ? inr : mine;
    if (pool.length === 1) await db.adAccount.update({ where: { id: pool[0].id }, data: { isPrimary: true } });
  }

  const mcs = await merchantIds(connectionId);
  for (const m of mcs) {
    await db.catalog.upsert({
      where: { platform_externalId: { platform: "GOOGLE", externalId: m } },
      create: { connectionId, platform: "GOOGLE", externalId: m, name: `Merchant Center ${m}`, isPrimary: mcs.length === 1 },
      update: { connectionId },
    });
  }
  if (mcs.length === 1) {
    await db.adAccount.updateMany({
      where: { connectionId, platform: "GOOGLE", isMcc: false },
      data: { merchantCenterId: mcs[0] },
    });
  }
}
