import type { Connection, Store } from "@prisma/client";
import { db } from "@/server/db";
import { setProgress } from "@/server/sync-run";
import { loadExclusionEvaluator } from "@/server/exclusions";
import { paginate, runBulkQuery, shopifyGraphql, streamJsonl, type Page } from "./client";
import {
  PRODUCT_FIELDS, gidToId, mapOrder, mapProduct, orderFields,
  type GqlOrder, type GqlProduct, type MapCtx, type MappedOrder,
} from "./mappers";

const DAY = 86_400_000;
const BULK_THRESHOLD_DAYS = 14;
const NO_ALL_ORDERS_DAYS = 60; // without read_all_orders Shopify only exposes ~60 days

export async function getStore(connectionId: string): Promise<Store> {
  const s = await db.store.findFirst({ where: { connectionId } });
  if (!s) throw new Error("No Shopify store row for connection; run discover first");
  return s;
}

async function mapCtx(orgId: string): Promise<MapCtx> {
  const [org, evaluate] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } }),
    loadExclusionEvaluator(orgId),
  ]);
  return { tz: org.timezone, evaluate };
}

// ───────────────────────── persistence (idempotent) ─────────────────────────
export async function persistOrder(storeId: string, m: MappedOrder): Promise<void> {
  let customerId: string | null = null;
  if (m.customer) {
    const c = m.customer;
    const row = await db.customer.upsert({
      where: { storeId_shopifyId: { storeId, shopifyId: c.shopifyId } },
      create: {
        storeId, shopifyId: c.shopifyId, emailHash: c.emailHash, phoneHash: c.phoneHash, tags: c.tags,
        firstOrderAt: c.orderCreatedAt, ordersCount: c.ordersCount, totalSpent: c.totalSpent,
        state: c.state, city: c.city, pincode: c.pincode,
      },
      update: {
        emailHash: c.emailHash, phoneHash: c.phoneHash, tags: c.tags, ordersCount: c.ordersCount,
        totalSpent: c.totalSpent, state: c.state, city: c.city, pincode: c.pincode,
      },
    });
    // Keep the earliest order date seen.
    if (!row.firstOrderAt || row.firstOrderAt > c.orderCreatedAt) {
      await db.customer.update({ where: { id: row.id }, data: { firstOrderAt: c.orderCreatedAt } });
    }
    customerId = row.id;
  }
  // rtoStatus is only overwritten when we positively detected one (courier tools may set it elsewhere).
  const { rtoStatus, rtoMarkedAt, ...rest } = m.data;
  const update = rtoStatus === "NONE" ? rest : { ...rest, rtoStatus, rtoMarkedAt };
  await db.$transaction(async (tx) => {
    const order = await tx.order.upsert({
      where: { storeId_shopifyId: { storeId, shopifyId: m.shopifyId } },
      create: { ...m.data, storeId, customerId },
      update: { ...update, customerId },
    });
    await tx.orderLineItem.deleteMany({ where: { orderId: order.id } });
    if (m.lineItems.length) await tx.orderLineItem.createMany({ data: m.lineItems.map((l) => ({ ...l, orderId: order.id })) });
    for (const r of m.refunds) {
      await tx.refund.upsert({
        where: { orderId_shopifyId: { orderId: order.id, shopifyId: r.shopifyId } },
        create: { ...r, orderId: order.id },
        update: { amount: r.amount, note: r.note, createdAt: r.createdAt },
      });
    }
  });
}

export async function persistProduct(storeId: string, p: GqlProduct): Promise<void> {
  const m = mapProduct(p);
  await db.$transaction(async (tx) => {
    const prod = await tx.product.upsert({
      where: { storeId_shopifyId: { storeId, shopifyId: m.shopifyId } },
      create: { storeId, shopifyId: m.shopifyId, ...m.product },
      update: m.product,
    });
    for (const v of m.variants) {
      await tx.variant.upsert({
        where: { productId_shopifyId: { productId: prod.id, shopifyId: v.shopifyId } },
        create: { ...v, productId: prod.id },
        update: v,
      });
    }
    await tx.variant.deleteMany({ where: { productId: prod.id, shopifyId: { notIn: m.variants.map((v) => v.shopifyId) } } });
    const colIds: string[] = [];
    for (const c of m.collections) {
      const col = await tx.collection.upsert({
        where: { storeId_shopifyId: { storeId, shopifyId: c.shopifyId } },
        create: { storeId, ...c },
        update: { title: c.title, handle: c.handle },
      });
      colIds.push(col.id);
    }
    await tx.productCollection.deleteMany({ where: { productId: prod.id } });
    if (colIds.length) await tx.productCollection.createMany({ data: colIds.map((collectionId) => ({ productId: prod.id, collectionId })), skipDuplicates: true });
  });
}

export async function deleteProduct(storeId: string, shopifyId: string) {
  await db.product.deleteMany({ where: { storeId, shopifyId } });
}

// ───────────────────────── orders ─────────────────────────
export interface OrderWindow {
  from: Date;
  syncRunId?: string;
  /** Progress band this call may occupy (default 0-95). */
  progress?: [number, number];
}

// customerJourneySummary needs extra scopes on some shops; drop it for the process after first denial.
let journeyOk = true;
async function withJourney<T>(fn: (journey: boolean) => Promise<T>): Promise<T> {
  try {
    return await fn(journeyOk);
  } catch (e) {
    if (journeyOk && e instanceof Error && /customerJourney/i.test(e.message)) {
      journeyOk = false;
      return fn(false);
    }
    throw e;
  }
}

type OrdersData = { orders: Page<GqlOrder> };

export async function syncOrders(
  connection: Connection,
  window: OrderWindow,
): Promise<{ rows: number; maxUpdatedAt: Date | null }> {
  const shop = connection.externalId!;
  const store = await getStore(connection.id);
  const ctx = await mapCtx(connection.orgId);
  const now = Date.now();
  let from = window.from;
  if (!connection.scopes.includes("read_all_orders") && now - from.getTime() > NO_ALL_ORDERS_DAYS * DAY) {
    console.warn(`[shopify] ${shop}: no read_all_orders scope; clamping window to ${NO_ALL_ORDERS_DAYS} days`);
    from = new Date(now - NO_ALL_ORDERS_DAYS * DAY);
  }
  const filter = `updated_at:>='${from.toISOString()}'`;
  const [p0, p1] = window.progress ?? [0, 95];
  let rows = 0;
  let pending = 0;
  let maxUpdated: Date | null = null;

  const handle = async (o: GqlOrder) => {
    await persistOrder(store.id, mapOrder(o, ctx));
    rows++;
    pending++;
    const u = new Date(o.updatedAt);
    if (!maxUpdated || u > maxUpdated) maxUpdated = u;
    if (pending >= 50 && window.syncRunId) {
      const frac = Math.min(1, (u.getTime() - from.getTime()) / Math.max(1, now - from.getTime()));
      await setProgress(window.syncRunId, p0 + (p1 - p0) * frac, pending);
      pending = 0;
    }
  };

  if ((now - from.getTime()) / DAY > BULK_THRESHOLD_DAYS) {
    await withJourney(async (j) => {
      const url = await runBulkQuery(
        connection.id, shop,
        `{ orders(query: "${filter}") { edges { node { ${orderFields(true, j)} } } } }`,
      );
      if (!url) return;
      // JSONL: parents first, their connection children follow with __parentId.
      let cur: (GqlOrder & { lineItems: { edges: { node: never }[] }; shippingLines: { edges: { node: never }[] } }) | null = null;
      for await (const line of streamJsonl<Record<string, unknown> & { id: string; __parentId?: string }>(url)) {
        if (!line.__parentId) {
          if (cur) await handle(cur);
          cur = { ...(line as unknown as GqlOrder), lineItems: { edges: [] }, shippingLines: { edges: [] } };
        } else if (cur && line.__parentId === cur.id) {
          const bucket = line.id.includes("/LineItem/") ? cur.lineItems : line.id.includes("/ShippingLine/") ? cur.shippingLines : null;
          bucket?.edges.push({ node: line as never });
        }
      }
      if (cur) await handle(cur);
    });
  } else {
    await withJourney(async (j) => {
      const q = `query($after: String, $q: String) { orders(first: 20, after: $after, query: $q, sortKey: UPDATED_AT) {
        nodes { ${orderFields(false, j)} } pageInfo { hasNextPage endCursor } } }`;
      for await (const o of paginate<OrdersData, GqlOrder>(connection.id, shop, q, { q: filter }, (d) => d.orders)) {
        await handle(o);
      }
    });
  }
  if (pending && window.syncRunId) await setProgress(window.syncRunId, p1, pending);
  if (rows) await db.store.update({ where: { id: store.id }, data: { lastOrderSyncAt: new Date(now - 2 * 60_000) } });
  return { rows, maxUpdatedAt: maxUpdated };
}

export async function syncOrderByGid(connection: Connection, gid: string): Promise<boolean> {
  const store = await getStore(connection.id);
  const ctx = await mapCtx(connection.orgId);
  const o = await withJourney((j) =>
    shopifyGraphql<{ node: GqlOrder | null }>(
      connection.id, connection.externalId!,
      `query($id: ID!) { node(id: $id) { ... on Order { ${orderFields(false, j)} } } }`, { id: gid },
    ),
  );
  if (!o.node) return false;
  await persistOrder(store.id, mapOrder(o.node, ctx));
  return true;
}

// ───────────────────────── catalog ─────────────────────────
type ProductsData = { products: Page<GqlProduct> };

export async function syncCatalog(connection: Connection, opts: { since?: Date; syncRunId?: string; progress?: [number, number] } = {}): Promise<number> {
  const shop = connection.externalId!;
  const store = await getStore(connection.id);
  const [p0, p1] = opts.progress ?? [0, 95];
  const q = `query($after: String, $q: String) { products(first: 10, after: $after, query: $q) {
    nodes { ${PRODUCT_FIELDS} } pageInfo { hasNextPage endCursor } } }`;
  const filter = opts.since ? `updated_at:>='${opts.since.toISOString()}'` : null;
  let rows = 0;
  for await (const p of paginate<ProductsData, GqlProduct>(connection.id, shop, q, { q: filter }, (d) => d.products)) {
    await persistProduct(store.id, p);
    rows++;
    if (rows % 50 === 0 && opts.syncRunId) await setProgress(opts.syncRunId, p0 + (p1 - p0) * (1 - 1 / (1 + rows / 500)), 50); // asymptotic: total is unknown
  }
  return rows;
}

export async function syncProductByGid(connection: Connection, gid: string): Promise<boolean> {
  const store = await getStore(connection.id);
  const r = await shopifyGraphql<{ node: GqlProduct | null }>(
    connection.id, connection.externalId!,
    `query($id: ID!) { node(id: $id) { ... on Product { ${PRODUCT_FIELDS} } } }`, { id: gid },
  );
  if (!r.node) return false;
  await persistProduct(store.id, r.node);
  return true;
}

/** Looks up the owning product of an inventory item (webhook path) and refreshes it. */
export async function syncProductByInventoryItem(connection: Connection, inventoryItemId: string): Promise<boolean> {
  const store = await getStore(connection.id);
  const known = await db.variant.findFirst({
    where: { inventoryItemId, product: { storeId: store.id } },
    include: { product: { select: { shopifyId: true } } },
  });
  let productId = known?.product.shopifyId;
  if (!productId) {
    const r = await shopifyGraphql<{ inventoryItem: { variant: { product: { id: string } } | null } | null }>(
      connection.id, connection.externalId!,
      `query($id: ID!) { inventoryItem(id: $id) { variant { product { id } } } }`,
      { id: `gid://shopify/InventoryItem/${inventoryItemId}` },
    );
    const gid = r.inventoryItem?.variant?.product.id;
    productId = gid ? gidToId(gid) : undefined;
  }
  return productId ? syncProductByGid(connection, `gid://shopify/Product/${productId}`) : false;
}

/** units7d / units30d from non-excluded, non-cancelled order lines. */
export async function recomputeVelocity(storeId: string): Promise<void> {
  await db.$executeRaw`
    UPDATE "Product" p SET "units7d" = COALESCE(a.u7, 0), "units30d" = COALESCE(a.u30, 0)
    FROM (
      SELECT p2.id,
        SUM(CASE WHEN o.id IS NOT NULL AND o."createdAt" >= now() - interval '7 days' THEN li.quantity ELSE 0 END)::int AS u7,
        SUM(CASE WHEN o.id IS NOT NULL THEN li.quantity ELSE 0 END)::int AS u30
      FROM "Product" p2
      LEFT JOIN "OrderLineItem" li ON li."productId" = p2."shopifyId"
      LEFT JOIN "Order" o ON o.id = li."orderId" AND o."storeId" = p2."storeId"
        AND o."isExcluded" = false AND o."cancelledAt" IS NULL AND o."createdAt" >= now() - interval '30 days'
      WHERE p2."storeId" = ${storeId}
      GROUP BY p2.id
    ) a WHERE p.id = a.id`;
}
