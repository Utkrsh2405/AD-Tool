import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { upsertConnection } from "@/server/connections/store";
import { hashPii } from "@/server/crypto/vault";
import { COLLECTIONS, type GenCustomer, type GenOrder, type GenProduct } from "./generators";
import { DEMO_EXTERNAL_PREFIX } from "./guard";

export const DEMO_SHOP_DOMAIN = "demo-store.myshopify.com";
const CHUNK = 1000;

async function chunked<T>(rows: T[], fn: (c: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await fn(rows.slice(i, i + CHUNK));
}

export interface ShopSeed {
  storeId: string;
  connectionId: string;
  /** GenProduct.idx -> Product.id */
  productIds: string[];
}

/** Shopify connection, store, collections, products, customers, orders, line items and refunds. */
export async function seedShop(orgId: string, userId: string, products: GenProduct[], customers: GenCustomer[], orders: GenOrder[], today: string): Promise<ShopSeed> {
  const conn = await upsertConnection({
    orgId, platform: "SHOPIFY", externalId: `${DEMO_EXTERNAL_PREFIX}${DEMO_SHOP_DOMAIN}`, displayName: "Demo Store (demo)",
    accessToken: "demo-not-a-real-token", scopes: ["read_products", "read_orders"], config: { demo: true }, connectedById: userId,
  });
  const taken = await db.store.findUnique({ where: { shopDomain: DEMO_SHOP_DOMAIN }, select: { orgId: true } });
  const domain = taken && taken.orgId !== orgId ? `demo-store-${orgId.slice(-6)}.myshopify.com` : DEMO_SHOP_DOMAIN;
  const store = await db.store.upsert({
    where: { shopDomain: domain },
    create: { orgId, connectionId: conn.id, shopDomain: domain, shopName: "Demo Store", currency: "INR", timezone: "Asia/Kolkata", lastOrderSyncAt: new Date() },
    update: { orgId, connectionId: conn.id, lastOrderSyncAt: new Date() },
  });

  const collIds = new Map<string, string>();
  await db.collection.createMany({
    data: COLLECTIONS.map((c) => {
      const id = randomUUID();
      collIds.set(c.handle, id);
      return { id, storeId: store.id, shopifyId: `demo-c-${c.handle}`, title: c.title, handle: c.handle };
    }),
  });

  // Units sold feed the "bestseller / velocity" product-set rules.
  const units30 = new Map<number, number>();
  const units7 = new Map<number, number>();
  for (const o of orders) {
    if (o.cancelled || o.isTest) continue;
    for (const l of o.lines) {
      if (o.ageDays < 30) units30.set(l.productIdx, (units30.get(l.productIdx) ?? 0) + l.qty);
      if (o.ageDays < 7) units7.set(l.productIdx, (units7.get(l.productIdx) ?? 0) + l.qty);
    }
  }
  const now = new Date();
  const productIds = products.map(() => randomUUID());
  await db.product.createMany({
    data: products.map((p) => ({
      id: productIds[p.idx], storeId: store.id, shopifyId: p.shopifyId, title: p.title, handle: p.handle, productType: p.productType,
      vendor: p.vendor, tags: p.tags, status: p.status, imageUrl: p.imageUrl, minPrice: p.minPrice, maxPrice: p.maxPrice,
      compareAtMax: p.compareAtMax, totalInventory: p.totalInventory, inStockVariantPct: p.inStockVariantPct,
      units30d: units30.get(p.idx) ?? 0, units7d: units7.get(p.idx) ?? 0, updatedAtShop: now,
    })),
  });
  await db.variant.createMany({
    data: products.flatMap((p) => p.variants.map((v) => ({
      productId: productIds[p.idx], shopifyId: v.shopifyId, sku: v.sku, title: v.title, price: v.price, compareAtPrice: v.compareAt,
      cost: v.cost, inventoryQty: v.qty, inventoryItemId: v.inventoryItemId, barcode: v.barcode,
    }))),
  });
  await db.productCollection.createMany({
    data: products.flatMap((p) => p.collections.map((h) => ({ productId: productIds[p.idx], collectionId: collIds.get(h) as string }))),
  });

  const custIds = customers.map(() => randomUUID());
  await chunked(customers, (c) => db.customer.createMany({
    data: c.map((x) => ({
      id: custIds[x.idx], storeId: store.id, shopifyId: `demo-cu-${x.idx + 1}`, emailHash: hashPii(x.email), phoneHash: hashPii(x.phone),
      tags: x.tags, firstOrderAt: x.firstOrderAt, ordersCount: x.ordersCount, totalSpent: x.totalSpent, state: x.state, city: x.city, pincode: x.pincode,
    })),
  }));

  const orderIds = orders.map(() => randomUUID());
  await chunked(orders, (c) => db.order.createMany({
    data: c.map((o): Prisma.OrderCreateManyInput => ({
      id: orderIds[o.seq - 1], storeId: store.id, shopifyId: `demo-o-${o.seq}`, name: o.name, createdAt: o.createdAt,
      orderDateIst: new Date(`${o.day}T00:00:00Z`), updatedAtShop: o.createdAt, cancelledAt: o.cancelled ? new Date(o.createdAt.getTime() + 7_200_000) : null,
      customerId: custIds[o.customerIdx], isNewCustomer: o.isNewCustomer, currency: "INR", grossSales: o.grossSales, discounts: o.discounts,
      refunds: o.refunds, shipping: o.shipping, taxAmount: o.tax, totalPrice: o.totalPrice, netSales: o.netSales, paymentMode: o.paymentMode,
      paymentGateway: o.gateway, codFee: o.codFee, rtoStatus: o.rtoStatus, rtoMarkedAt: o.rtoMarkedAt, shipPincode: o.pincode, shipState: o.state,
      shipCity: o.city, cityTier: o.tier, financialStatus: o.financialStatus, fulfillmentStatus: o.fulfillmentStatus, note: o.note, tags: o.tags,
      discountCodes: o.discountCodes, salesChannel: o.salesChannel, isTest: o.isTest, isDraftOrigin: o.isDraft,
      landingUtmSource: o.utm.source, landingUtmMedium: o.utm.medium, landingUtmCampaign: o.utm.campaign, landingUtmContent: o.utm.content,
    })),
  }));
  const lines = orders.flatMap((o) => o.lines.map((l, k) => ({ o, l, k })));
  await chunked(lines, (c) => db.orderLineItem.createMany({
    data: c.map(({ o, l, k }) => ({
      orderId: orderIds[o.seq - 1], shopifyId: `demo-l-${o.seq}-${k}`, productId: productIds[l.productIdx],
      variantId: products[l.productIdx].variants[l.variantIdx].shopifyId, sku: l.sku, title: l.title, quantity: l.qty, price: l.price,
      discount: l.discount, cogs: l.cogs,
    })),
  }));
  const refunds = orders.flatMap((o) => o.refundAmounts.map((amount, k) => ({ o, amount, k })));
  await chunked(refunds, (c) => db.refund.createMany({
    data: c.map(({ o, amount, k }) => ({
      orderId: orderIds[o.seq - 1], shopifyId: `demo-r-${o.seq}-${k}`, createdAt: new Date(o.createdAt.getTime() + 5 * 86_400_000), amount,
      note: o.rtoStatus === "CUSTOMER_RETURN" ? "Customer return" : "Partial refund",
    })),
  }));
  void today;
  return { storeId: store.id, connectionId: conn.id, productIds };
}
