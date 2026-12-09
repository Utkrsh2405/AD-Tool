import { db } from "@/server/db";
import { shopifyGraphql } from "./client";

/** Seeds the Store row. Org timezone is deliberately left untouched. */
export async function discover(connectionId: string): Promise<void> {
  const conn = await db.connection.findUniqueOrThrow({ where: { id: connectionId } });
  const shop = conn.externalId;
  if (!shop) throw new Error("Shopify connection has no shop domain");
  const data = await shopifyGraphql<{ shop: { name: string; currencyCode: string; ianaTimezone: string } }>(
    connectionId,
    shop,
    `{ shop { name currencyCode ianaTimezone } }`,
  );
  const s = data.shop;
  await db.store.upsert({
    where: { shopDomain: shop },
    create: {
      orgId: conn.orgId,
      connectionId,
      shopDomain: shop,
      shopName: s.name,
      currency: s.currencyCode,
      timezone: s.ianaTimezone,
    },
    // Reconnects may create a new connection row; re-point the store at it.
    update: { connectionId, shopName: s.name, currency: s.currencyCode, timezone: s.ianaTimezone },
  });
}
