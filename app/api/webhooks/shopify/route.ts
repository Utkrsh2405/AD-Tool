import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { enqueueIntegrationSync } from "@/lib/sync-queue";
import { prisma } from "@/lib/prisma";

const resourceByTopic: Record<string, "orders" | "products"> = {
  "orders/create": "orders",
  "orders/updated": "orders",
  "products/update": "products",
};

function verifyWebhook(rawBody: string, received: string | null) {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  if (!secret) throw new Error("SHOPIFY_WEBHOOK_SECRET must be configured.");
  if (!received || !/^[A-Za-z0-9+/]{43}=$/.test(received)) return false;

  const expected = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest();
  const actual = Buffer.from(received, "base64");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (
    !verifyWebhook(
      rawBody,
      request.headers.get("x-shopify-hmac-sha256"),
    )
  ) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  const topic = request.headers.get("x-shopify-topic") ?? "";
  const resource = resourceByTopic[topic];
  if (!resource) return new NextResponse(null, { status: 204 });

  const shop = request.headers
    .get("x-shopify-shop-domain")
    ?.toLowerCase();
  if (!shop || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) {
    return NextResponse.json({ error: "Invalid Shopify shop header." }, { status: 400 });
  }

  const integrations = await prisma.integration.findMany({
    where: { platform: "SHOPIFY", shopDomain: shop, status: "CONNECTED" },
    select: { id: true },
  });
  if (integrations.length === 0) return new NextResponse(null, { status: 202 });

  const webhookId = request.headers.get("x-shopify-webhook-id");
  await Promise.all(
    integrations.map((integration) =>
      enqueueIntegrationSync(
        integration.id,
        resource,
        webhookId
          ? `webhook-${integration.id}-${webhookId.replace(/[^a-zA-Z0-9_-]/g, "")}`
          : undefined,
      ),
    ),
  );
  return new NextResponse(null, { status: 202 });
}
