import { Platform, Prisma, ProductSetStatus } from "@prisma/client";
import { z } from "zod";
import { graphPost } from "@/lib/integrations/meta/client";
import { getAccessToken } from "@/lib/integrations/token";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_GOOGLE_ITEM_ID_TEMPLATE,
  DEFAULT_META_ITEM_ID_TEMPLATE,
  productMatches,
  productRuleTreeSchema,
  renderItemId,
  type ProductSnapshot,
} from "@/lib/product-sets/rules";

export const destinationSettingsSchema = z.object({
  itemIdTemplate: z.string().trim().min(1).max(120).optional(),
  country: z.string().trim().regex(/^[A-Z]{2}$/).optional(),
});
export type DestinationSettings = z.infer<typeof destinationSettingsSchema>;

/** Keeps the retailer_id filter payload bounded; larger sets should be filtered by catalog fields instead. */
export const META_MAX_RETAILER_IDS = 5_000;

const productInclude = {
  variants: { select: { externalId: true, sku: true, price: true, inventoryQuantity: true } },
  collections: { select: { collection: { select: { title: true, handle: true } } } },
} satisfies Prisma.ShopifyProductInclude;

type ProductWithRelations = Prisma.ShopifyProductGetPayload<{ include: typeof productInclude }>;

export const SALES_VELOCITY_DAYS = 30;

/** Units sold per day over the last 30 days from synced, non-test, non-cancelled orders, keyed by Shopify product ID. */
async function salesVelocityByProduct(workspaceId: string, now = new Date()) {
  const since = new Date(now.getTime() - SALES_VELOCITY_DAYS * 86_400_000);
  const rows = await prisma.shopifyOrderLineItem.groupBy({
    by: ["productExternalId"],
    where: {
      productExternalId: { not: null },
      order: { workspaceId, test: false, cancelledAt: null, createdAtShopify: { gte: since } },
    },
    _sum: { quantity: true, quantityRefunded: true },
  });
  return new Map(rows.map((row) => [
    row.productExternalId as string,
    ((row._sum.quantity ?? 0) - (row._sum.quantityRefunded ?? 0)) / SALES_VELOCITY_DAYS,
  ]));
}

function toSnapshot(product: ProductWithRelations, velocity: Map<string, number>): ProductSnapshot {
  return {
    title: product.title,
    vendor: product.vendor,
    productType: product.productType,
    status: product.status,
    tags: product.tags,
    collections: product.collections.flatMap(({ collection }) =>
      collection.handle ? [collection.title, collection.handle] : [collection.title],
    ),
    skus: product.variants.flatMap((variant) => (variant.sku ? [variant.sku] : [])),
    prices: product.variants.map((variant) => Number(variant.price)),
    inventory: product.variants.reduce((sum, variant) => sum + variant.inventoryQuantity, 0),
    salesVelocity: velocity.get(product.externalId) ?? 0,
  };
}

export async function previewProductSetRules(workspaceId: string, rules: unknown) {
  const tree = productRuleTreeSchema.parse(rules);
  const [products, velocity] = await Promise.all([
    prisma.shopifyProduct.findMany({ where: { workspaceId }, include: productInclude }),
    salesVelocityByProduct(workspaceId),
  ]);
  return products.filter((product) => productMatches(tree, toSnapshot(product, velocity)));
}

export async function evaluateProductSet(productSetId: string) {
  const productSet = await prisma.productSet.findUniqueOrThrow({
    where: { id: productSetId },
    select: { id: true, workspaceId: true, rules: true },
  });
  const matched = await previewProductSetRules(productSet.workspaceId, productSet.rules);
  const now = new Date();
  await prisma.$transaction([
    prisma.productSetItem.deleteMany({
      where: { productSetId, productId: { notIn: matched.map((product) => product.id) } },
    }),
    prisma.productSetItem.createMany({
      data: matched.map((product) => ({ productSetId, productId: product.id, matchedAt: now })),
      skipDuplicates: true,
    }),
    prisma.productSet.update({ where: { id: productSetId }, data: { lastEvaluatedAt: now } }),
  ]);
  return matched.length;
}

export type FeedItem = { productTitle: string; itemId: string };

export async function productSetItemIds(productSetId: string, platform: Platform, settings: DestinationSettings) {
  const template = settings.itemIdTemplate ??
    (platform === Platform.GOOGLE_ADS ? DEFAULT_GOOGLE_ITEM_ID_TEMPLATE : DEFAULT_META_ITEM_ID_TEMPLATE);
  const items = await prisma.productSetItem.findMany({
    where: { productSetId },
    select: {
      product: {
        select: { externalId: true, title: true, variants: { select: { externalId: true, sku: true } } },
      },
    },
  });
  return items.flatMap(({ product }) =>
    product.variants.map((variant): FeedItem => ({
      productTitle: product.title,
      itemId: renderItemId(template, {
        productId: product.externalId,
        variantId: variant.externalId,
        sku: variant.sku,
        country: settings.country ?? "US",
      }),
    })),
  );
}

const metaSetResponseSchema = z.object({ id: z.string().optional(), success: z.boolean().optional() }).passthrough();

async function publishMetaDestination(
  productSet: { id: string; workspaceId: string; name: string },
  destination: { id: string; externalCatalogId: string | null; externalSetId: string | null; settings: Prisma.JsonValue },
) {
  if (!destination.externalCatalogId) throw new Error("Meta destination needs a catalog ID.");
  const integration = await prisma.integration.findFirst({
    where: { workspaceId: productSet.workspaceId, platform: Platform.META, status: "CONNECTED" },
    select: { id: true },
  });
  if (!integration) throw new Error("Connect Meta before publishing product sets.");
  const settings = destinationSettingsSchema.parse(destination.settings ?? {});
  const itemIds = [...new Set((await productSetItemIds(productSet.id, Platform.META, settings)).map((item) => item.itemId))];
  if (itemIds.length > META_MAX_RETAILER_IDS) {
    throw new Error(`Product set has ${itemIds.length} catalog items; Meta publishing supports up to ${META_MAX_RETAILER_IDS}. Narrow the rules.`);
  }
  // An empty is_any list is rejected, so an empty set uses a filter that matches nothing.
  const filter = itemIds.length
    ? { retailer_id: { is_any: itemIds } }
    : { retailer_id: { eq: "__adtool_empty_set__" } };
  const token = await getAccessToken(integration.id);
  const name = `${productSet.name} (AD-Tool)`;
  if (destination.externalSetId) {
    await graphPost(destination.externalSetId, token, { name, filter }, metaSetResponseSchema);
    return destination.externalSetId;
  }
  const created = await graphPost(`${destination.externalCatalogId}/product_sets`, token, { name, filter }, metaSetResponseSchema);
  if (!created.id) throw new Error("Meta did not return a product set ID.");
  return created.id;
}

/** Re-evaluates the rules, then pushes membership to every destination. Google destinations are served as a supplemental feed. */
export async function publishProductSet(productSetId: string) {
  const matched = await evaluateProductSet(productSetId);
  const productSet = await prisma.productSet.findUniqueOrThrow({
    where: { id: productSetId },
    select: {
      id: true, workspaceId: true, name: true,
      destinations: { select: { id: true, platform: true, externalCatalogId: true, externalSetId: true, settings: true, customLabelIndex: true } },
    },
  });
  const errors: string[] = [];
  for (const destination of productSet.destinations) {
    try {
      let externalSetId = destination.externalSetId;
      if (destination.platform === Platform.META) {
        externalSetId = await publishMetaDestination(productSet, destination);
      } else if (destination.platform === Platform.GOOGLE_ADS) {
        if (destination.customLabelIndex === null || destination.customLabelIndex < 0 || destination.customLabelIndex > 4) {
          throw new Error("Google destination needs a custom label index between 0 and 4.");
        }
      } else {
        throw new Error("Product sets can only be published to Meta or Google Ads.");
      }
      await prisma.productSetDestination.update({
        where: { id: destination.id },
        data: { externalSetId, lastSyncedAt: new Date(), lastSyncError: null },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 2000) : "Unknown publish error.";
      errors.push(`${destination.platform}: ${message}`);
      await prisma.productSetDestination.update({ where: { id: destination.id }, data: { lastSyncError: message } });
    }
  }
  await prisma.productSet.update({
    where: { id: productSetId },
    data: { status: errors.length ? ProductSetStatus.SYNC_ERROR : ProductSetStatus.ACTIVE },
  });
  return { matched, destinations: productSet.destinations.length, errors };
}

/** Keeps published sets current after catalog syncs. */
export async function refreshActiveProductSets(workspaceId?: string) {
  const sets = await prisma.productSet.findMany({
    where: { status: { in: [ProductSetStatus.ACTIVE, ProductSetStatus.SYNC_ERROR] }, ...(workspaceId ? { workspaceId } : {}) },
    select: { id: true },
  });
  for (const set of sets) await publishProductSet(set.id);
  return sets.length;
}
