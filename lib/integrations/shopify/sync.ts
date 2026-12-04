import { z } from "zod";
import { getAccessToken } from "@/lib/integrations/token";
import { prisma } from "@/lib/prisma";

const moneyBagSchema = z
  .object({
    shopMoney: z.object({ amount: z.string() }).passthrough().optional(),
  })
  .passthrough()
  .optional();

const pageInfoSchema = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullable(),
});

const orderSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    customer: z.object({ id: z.string() }).nullable().optional(),
    currencyCode: z.string(),
    displayFinancialStatus: z.string().nullable().optional(),
    displayFulfillmentStatus: z.string().nullable().optional(),
    sourceName: z.string().nullable().optional(),
    test: z.boolean(),
    cancelledAt: z.string().nullable().optional(),
    processedAt: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    subtotalPriceSet: moneyBagSchema,
    totalDiscountsSet: moneyBagSchema,
    totalTaxSet: moneyBagSchema,
    totalShippingPriceSet: moneyBagSchema,
    totalRefundedSet: moneyBagSchema,
    totalPriceSet: moneyBagSchema,
    note: z.string().nullable().optional(),
    tags: z.array(z.string()).default([]),
    lineItems: z.object({
      nodes: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          quantity: z.number().int(),
          currentQuantity: z.number().int().optional(),
          sku: z.string().nullable().optional(),
          product: z.object({ id: z.string() }).nullable().optional(),
          variant: z.object({ id: z.string() }).nullable().optional(),
          originalUnitPriceSet: moneyBagSchema,
          discountAllocations: z.array(
            z.object({ allocatedAmountSet: moneyBagSchema }),
          ),
          taxLines: z.array(z.object({ priceSet: moneyBagSchema })),
        }),
      ),
    }),
    refunds: z.array(
      z.object({
        id: z.string(),
        createdAt: z.string().nullable().optional(),
        note: z.string().nullable().optional(),
        totalRefundedSet: moneyBagSchema,
      }),
    ),
    discountApplications: z.object({
      nodes: z.array(
        z.object({
          __typename: z.string(),
          code: z.string().nullable().optional(),
        }),
      ),
    }),
  })
  .passthrough();

const productsDataSchema = z.object({
  products: z.object({
    nodes: z.array(
      z
        .object({
          id: z.string(),
          title: z.string(),
          handle: z.string().nullable().optional(),
          vendor: z.string().nullable().optional(),
          productType: z.string().nullable().optional(),
          status: z.string().nullable().optional(),
          tags: z.array(z.string()).default([]),
          descriptionHtml: z.string().nullable().optional(),
          publishedAt: z.string().nullable().optional(),
          collections: z.object({
            nodes: z.array(z.object({ id: z.string(), title: z.string(), handle: z.string().nullable().optional() })),
          }).optional(),
          variants: z.object({
            nodes: z.array(
              z.object({
                id: z.string(),
                sku: z.string().nullable().optional(),
                title: z.string().nullable().optional(),
                price: z.string(),
                compareAtPrice: z.string().nullable().optional(),
                inventoryQuantity: z.number().int().nullable().optional(),
                barcode: z.string().nullable().optional(),
              }),
            ),
          }),
        })
        .passthrough(),
    ),
    pageInfo: pageInfoSchema,
  }),
});

const ordersDataSchema = z.object({
  orders: z.object({
    nodes: z.array(orderSchema),
    pageInfo: pageInfoSchema,
  }),
});

type OrdersData = z.infer<typeof ordersDataSchema>;
type ProductsData = z.infer<typeof productsDataSchema>;

const graphQlResponseSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

type IntegrationShop = {
  id: string;
  workspaceId: string;
  shopDomain: string | null;
  lastSyncedAt: Date | null;
};

function amount(value: { shopMoney?: { amount: string } } | undefined) {
  return value?.shopMoney?.amount ?? "0";
}

async function graphQl<T>(
  shop: string,
  accessToken: string,
  query: string,
  variables: Record<string, unknown>,
  schema: z.ZodType<T>,
) {
  const response = await fetch(
    `https://${shop}/admin/api/${process.env.SHOPIFY_API_VERSION ?? "2025-10"}/graphql.json`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shopify-access-token": accessToken,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(25_000),
    },
  );
  if (response.status === 429) {
    throw new Error("Shopify API rate limit reached; retry the sync job.");
  }
  if (!response.ok) throw new Error(`Shopify GraphQL request failed (${response.status}).`);

  const body = graphQlResponseSchema.parse(await response.json());
  if (body.errors?.length) {
    throw new Error(`Shopify GraphQL returned errors: ${body.errors.map((e) => e.message).join("; ")}`);
  }
  return schema.parse(body.data);
}

const ORDER_QUERY = `query Orders($cursor: String, $query: String) {
  orders(first: 100, after: $cursor, sortKey: UPDATED_AT, query: $query) {
    nodes {
      id name email customer { id } currencyCode displayFinancialStatus
      displayFulfillmentStatus sourceName test cancelledAt processedAt createdAt updatedAt
      subtotalPriceSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      totalTaxSet { shopMoney { amount } }
      totalShippingPriceSet { shopMoney { amount } }
      totalRefundedSet { shopMoney { amount } }
      totalPriceSet { shopMoney { amount } }
      note tags
      lineItems(first: 100) {
        nodes {
          id title quantity currentQuantity sku product { id } variant { id }
          originalUnitPriceSet { shopMoney { amount } }
          discountAllocations { allocatedAmountSet { shopMoney { amount } } }
          taxLines { priceSet { shopMoney { amount } } }
        }
      }
      refunds {
        id createdAt note totalRefundedSet { shopMoney { amount } }
      }
      discountApplications(first: 100) {
        nodes { __typename ... on DiscountCodeApplication { code } }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const PRODUCT_QUERY = `query Products($cursor: String) {
  products(first: 100, after: $cursor) {
    nodes {
      id title handle vendor productType status tags descriptionHtml publishedAt
      collections(first: 50) { nodes { id title handle } }
      variants(first: 250) {
        nodes {
          id sku title price compareAtPrice inventoryQuantity barcode
        }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

function getOrderFilter(lastSyncedAt: Date | null) {
  if (!lastSyncedAt) return null;
  const overlapFrom = new Date(lastSyncedAt.getTime() - 2 * 24 * 60 * 60 * 1000);
  return `updated_at:>${overlapFrom.toISOString()}`;
}

async function syncOrders(
  integration: IntegrationShop,
  shop: string,
  token: string,
  fullReconciliation: boolean,
) {
  let cursor: string | null = null;
  let written = 0;
  const query = fullReconciliation
    ? null
    : getOrderFilter(integration.lastSyncedAt);

  do {
    const data: OrdersData = await graphQl<OrdersData>(
      shop,
      token,
      ORDER_QUERY,
      { cursor, query },
      ordersDataSchema,
    );
    for (const order of data.orders.nodes) {
      const saved = await prisma.shopifyOrder.upsert({
        where: {
          workspaceId_externalId: {
            workspaceId: integration.workspaceId,
            externalId: order.id,
          },
        },
        create: {
          workspaceId: integration.workspaceId,
          externalId: order.id,
          orderNumber: order.name,
          name: order.name,
          email: order.email,
          customerExternalId: order.customer?.id,
          currency: order.currencyCode,
          financialStatus: order.displayFinancialStatus,
          fulfillmentStatus: order.displayFulfillmentStatus,
          sourceName: order.sourceName,
          salesChannel: order.sourceName,
          test: order.test,
          cancelledAt: order.cancelledAt ? new Date(order.cancelledAt) : null,
          processedAt: order.processedAt ? new Date(order.processedAt) : null,
          createdAtShopify: new Date(order.createdAt),
          updatedAtShopify: new Date(order.updatedAt),
          subtotal: amount(order.subtotalPriceSet),
          totalDiscounts: amount(order.totalDiscountsSet),
          totalTax: amount(order.totalTaxSet),
          totalShipping: amount(order.totalShippingPriceSet),
          totalRefunded: amount(order.totalRefundedSet),
          total: amount(order.totalPriceSet),
          note: order.note,
          tags: order.tags,
        },
        update: {
          orderNumber: order.name,
          name: order.name,
          email: order.email,
          customerExternalId: order.customer?.id,
          currency: order.currencyCode,
          financialStatus: order.displayFinancialStatus,
          fulfillmentStatus: order.displayFulfillmentStatus,
          sourceName: order.sourceName,
          salesChannel: order.sourceName,
          test: order.test,
          cancelledAt: order.cancelledAt ? new Date(order.cancelledAt) : null,
          processedAt: order.processedAt ? new Date(order.processedAt) : null,
          createdAtShopify: new Date(order.createdAt),
          updatedAtShopify: new Date(order.updatedAt),
          subtotal: amount(order.subtotalPriceSet),
          totalDiscounts: amount(order.totalDiscountsSet),
          totalTax: amount(order.totalTaxSet),
          totalShipping: amount(order.totalShippingPriceSet),
          totalRefunded: amount(order.totalRefundedSet),
          total: amount(order.totalPriceSet),
          note: order.note,
          tags: order.tags,
        },
      });

      await prisma.$transaction([
        prisma.shopifyOrderLineItem.deleteMany({ where: { orderId: saved.id } }),
        prisma.shopifyRefund.deleteMany({ where: { orderId: saved.id } }),
        prisma.shopifyDiscount.deleteMany({ where: { orderId: saved.id } }),
        prisma.shopifyOrderLineItem.createMany({
          data: order.lineItems.nodes.map((item) => ({
            orderId: saved.id,
            externalId: item.id,
            productExternalId: item.product?.id,
            variantExternalId: item.variant?.id,
            sku: item.sku,
            title: item.title,
            quantity: item.quantity,
            quantityRefunded: Math.max(0, item.quantity - (item.currentQuantity ?? item.quantity)),
            unitPrice: amount(item.originalUnitPriceSet),
            discountAmount: item.discountAllocations.reduce(
              (total, allocation) => total + Number(amount(allocation.allocatedAmountSet)),
              0,
            ).toFixed(6),
            taxAmount: item.taxLines.reduce(
              (total, line) => total + Number(amount(line.priceSet)),
              0,
            ).toFixed(6),
          })),
        }),
        prisma.shopifyRefund.createMany({
          data: order.refunds.map((refund) => ({
            orderId: saved.id,
            externalId: refund.id,
            processedAt: refund.createdAt ? new Date(refund.createdAt) : null,
            note: refund.note,
            total: amount(refund.totalRefundedSet),
          })),
        }),
        prisma.shopifyDiscount.createMany({
          data: order.discountApplications.nodes.map((discount) => ({
            orderId: saved.id,
            code: discount.code,
            title: discount.__typename,
          })),
        }),
      ]);
      written++;
    }
    cursor = data.orders.pageInfo.hasNextPage
      ? data.orders.pageInfo.endCursor
      : null;
  } while (cursor);

  return written;
}

async function syncProducts(
  integration: IntegrationShop,
  shop: string,
  token: string,
) {
  let cursor: string | null = null;
  let written = 0;

  do {
    const data: ProductsData = await graphQl<ProductsData>(
      shop,
      token,
      PRODUCT_QUERY,
      { cursor },
      productsDataSchema,
    );
    for (const product of data.products.nodes) {
      const saved = await prisma.shopifyProduct.upsert({
        where: {
          workspaceId_externalId: {
            workspaceId: integration.workspaceId,
            externalId: product.id,
          },
        },
        create: {
          workspaceId: integration.workspaceId,
          externalId: product.id,
          title: product.title,
          handle: product.handle,
          vendor: product.vendor,
          productType: product.productType,
          status: product.status,
          tags: product.tags,
          description: product.descriptionHtml,
          publishedAt: product.publishedAt ? new Date(product.publishedAt) : null,
        },
        update: {
          title: product.title,
          handle: product.handle,
          vendor: product.vendor,
          productType: product.productType,
          status: product.status,
          tags: product.tags,
          description: product.descriptionHtml,
          publishedAt: product.publishedAt ? new Date(product.publishedAt) : null,
        },
      });

      const collectionIds: string[] = [];
      for (const collection of product.collections?.nodes ?? []) {
        const savedCollection = await prisma.shopifyCollection.upsert({
          where: { workspaceId_externalId: { workspaceId: integration.workspaceId, externalId: collection.id } },
          create: {
            workspaceId: integration.workspaceId,
            externalId: collection.id,
            title: collection.title,
            handle: collection.handle,
          },
          update: { title: collection.title, handle: collection.handle },
          select: { id: true },
        });
        collectionIds.push(savedCollection.id);
      }
      await prisma.$transaction([
        prisma.shopifyProductCollection.deleteMany({
          where: { productId: saved.id, collectionId: { notIn: collectionIds } },
        }),
        prisma.shopifyProductCollection.createMany({
          data: collectionIds.map((collectionId) => ({ productId: saved.id, collectionId })),
          skipDuplicates: true,
        }),
      ]);

      for (const variant of product.variants.nodes) {
        await prisma.shopifyVariant.upsert({
          where: {
            productId_externalId: {
              productId: saved.id,
              externalId: variant.id,
            },
          },
          create: {
            productId: saved.id,
            externalId: variant.id,
            sku: variant.sku,
            title: variant.title,
            price: variant.price,
            compareAtPrice: variant.compareAtPrice,
            inventoryQuantity: variant.inventoryQuantity ?? 0,
            barcode: variant.barcode,
          },
          update: {
            sku: variant.sku,
            title: variant.title,
            price: variant.price,
            compareAtPrice: variant.compareAtPrice,
            inventoryQuantity: variant.inventoryQuantity ?? 0,
            barcode: variant.barcode,
          },
        });
      }
      written++;
    }
    cursor = data.products.pageInfo.hasNextPage
      ? data.products.pageInfo.endCursor
      : null;
  } while (cursor);

  return written;
}

export async function syncShopify(integrationId: string, resource: string) {
  const integration = await prisma.integration.findUnique({
    where: { id: integrationId },
    select: {
      id: true,
      workspaceId: true,
      shopDomain: true,
      lastSyncedAt: true,
      platform: true,
    },
  });
  if (!integration || integration.platform !== "SHOPIFY" || !integration.shopDomain) {
    throw new Error("Shopify integration is missing or has no shop domain.");
  }

  const token = await getAccessToken(integration.id);
  let ordersWritten = 0;
  let productsWritten = 0;
  if (["all", "orders", "reconcile"].includes(resource)) {
    ordersWritten = await syncOrders(
      integration,
      integration.shopDomain,
      token,
      resource === "reconcile",
    );
  }
  if (["all", "products", "reconcile"].includes(resource)) {
    productsWritten = await syncProducts(
      integration,
      integration.shopDomain,
      token,
    );
  }
  if (!["all", "orders", "products", "reconcile"].includes(resource)) {
    throw new Error(`Unsupported Shopify sync resource: ${resource}`);
  }
  return ordersWritten + productsWritten;
}
