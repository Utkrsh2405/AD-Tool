import { MembershipRole, Platform } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError, requireWorkspaceRole } from "@/lib/authorization";
import {
  enqueueIntegrationSync,
  scheduleIntegrationSync,
  type SyncResource,
} from "@/lib/sync-queue";
import { prisma } from "@/lib/prisma";

const platformBySlug: Record<string, Platform> = {
  shopify: "SHOPIFY",
  meta: "META",
  "google-ads": "GOOGLE_ADS",
};

const requestSchema = z.object({
  workspaceId: z.string().min(1),
  integrationId: z.string().min(1),
  resource: z.enum(["all", "orders", "products", "insights", "reconcile"]).default("all"),
  schedule: z.boolean().default(false),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform: slug } = await context.params;
  const platform = platformBySlug[slug];
  if (!platform) {
    return NextResponse.json({ error: "Unsupported integration." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sync request.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  if (
    (platform === Platform.SHOPIFY &&
      !["all", "orders", "products", "reconcile"].includes(parsed.data.resource)) ||
    (platform !== Platform.SHOPIFY &&
      !["all", "insights", "reconcile"].includes(parsed.data.resource))
  ) {
    return NextResponse.json(
      { error: "The requested resource is not supported by this platform." },
      { status: 400 },
    );
  }

  try {
    await requireWorkspaceRole(
      parsed.data.workspaceId,
      MembershipRole.ADMIN,
    );
    const integration = await prisma.integration.findFirst({
      where: {
        id: parsed.data.integrationId,
        workspaceId: parsed.data.workspaceId,
        platform,
        status: "CONNECTED",
      },
      select: { id: true },
    });
    if (!integration) {
      return NextResponse.json(
        { error: "Connected integration was not found in this workspace." },
        { status: 404 },
      );
    }

    const resource: SyncResource = parsed.data.resource;
    await enqueueIntegrationSync(integration.id, resource);
    if (parsed.data.schedule) {
      await scheduleIntegrationSync(integration.id);
    }
    return NextResponse.json({ queued: true, resource });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    throw error;
  }
}
