import type { WebhookProcessor } from "@/connectors/types";
import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import { RateLimitError } from "@/lib/rate-limit";
import { scheduleSetRefresh } from "@/server/productsets/refresh";
import { markConnection } from "@/server/connections/store";
import { ShopifyAuthError } from "@/connectors/shopify/client";
import {
  deleteProduct, getStore, syncOrderByGid, syncProductByGid, syncProductByInventoryItem,
} from "@/connectors/shopify/sync";

type Payload = { id?: number | string; admin_graphql_api_id?: string; order_id?: number | string; inventory_item_id?: number | string };

/** Webhook payloads are REST-shaped; we only trust the ids and re-fetch via GraphQL so the same mappers apply. */
export const processWebhook: WebhookProcessor = async (job) => {
  const ev = await db.webhookEvent.findUnique({ where: { id: job.data.webhookEventId } });
  if (!ev || ev.processedAt) return; // idempotent
  try {
    // The same shop may be connected in several orgs: apply the event to each.
    const conns = ev.shopDomain
      ? await db.connection.findMany({ where: { platform: "SHOPIFY", externalId: ev.shopDomain } })
      : [];
    if (conns.length && conns.every((c) => isDemoConnection(c))) {
      await db.webhookEvent.update({ where: { id: ev.id }, data: { processedAt: new Date() } }); // demo store: nothing to apply
      return;
    }
    if (!conns.length) throw new Error(`No connection for shop ${ev.shopDomain ?? "(unknown)"}`);
    const p = ev.payload as Payload;
    for (const conn of conns) {

    switch (ev.topic) {
      case "app/uninstalled":
        await markConnection(conn.id, "REVOKED", "App uninstalled from Shopify");
        break;
      case "orders/create":
      case "orders/updated":
      case "orders/cancelled": {
        const gid = p.admin_graphql_api_id ?? (p.id != null ? `gid://shopify/Order/${p.id}` : null);
        if (gid) await syncOrderByGid(conn, gid);
        break;
      }
      case "refunds/create":
        if (p.order_id != null) await syncOrderByGid(conn, `gid://shopify/Order/${p.order_id}`);
        break;
      case "products/update": {
        const gid = p.admin_graphql_api_id ?? (p.id != null ? `gid://shopify/Product/${p.id}` : null);
        if (gid) await syncProductByGid(conn, gid);
        break;
      }
      case "products/delete":
        if (p.id != null) await deleteProduct((await getStore(conn.id)).id, String(p.id));
        break;
      case "inventory_levels/update":
        if (p.inventory_item_id != null) await syncProductByInventoryItem(conn, String(p.inventory_item_id));
        break;
      default:
        break; // unsubscribed/unknown topic: ack and ignore
    }
    if (ev.topic === "products/update" || ev.topic === "products/delete" || ev.topic === "inventory_levels/update") {
      try {
        await scheduleSetRefresh(conn.orgId); // debounced; must never fail the webhook
      } catch (e) {
        console.warn(`[webhook] scheduleSetRefresh failed: ${(e as Error).message}`);
      }
    }
    }
    await db.webhookEvent.update({ where: { id: ev.id }, data: { processedAt: new Date(), error: null } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.webhookEvent.update({ where: { id: ev.id }, data: { error: msg.slice(0, 1000) } });
    if (e instanceof RateLimitError) throw e; // retried by BullMQ after the delay
    if (e instanceof ShopifyAuthError) return; // retry cannot help
    throw e;
  }
};
