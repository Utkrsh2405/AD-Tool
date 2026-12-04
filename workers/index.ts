import { Platform, SyncStatus } from "@prisma/client";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import type { SyncJobData } from "@/lib/sync-queue";
import { syncGoogleAds } from "@/lib/integrations/google-ads/sync";
import { syncMeta } from "@/lib/integrations/meta/sync";
import { syncShopify } from "@/lib/integrations/shopify/sync";
import { prisma } from "@/lib/prisma";

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) throw new Error("REDIS_URL must be configured.");

const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

async function processSync(data: SyncJobData) {
  const integration = await prisma.integration.findUnique({
    where: { id: data.integrationId },
    select: { id: true, workspaceId: true, platform: true, status: true },
  });
  if (!integration || integration.status !== "CONNECTED") {
    throw new Error("Integration is missing or disconnected.");
  }

  const run = await prisma.syncRun.create({
    data: {
      workspaceId: integration.workspaceId,
      integrationId: integration.id,
      resource: data.resource,
      status: SyncStatus.RUNNING,
      startedAt: new Date(),
    },
  });

  try {
    let recordsWritten: number;
    if (integration.platform === Platform.SHOPIFY) {
      recordsWritten = await syncShopify(integration.id, data.resource);
    } else if (integration.platform === Platform.META) {
      recordsWritten = await syncMeta(integration.id, data.resource);
    } else {
      recordsWritten = await syncGoogleAds(integration.id, data.resource);
    }

    await prisma.$transaction([
      prisma.syncRun.update({
        where: { id: run.id },
        data: {
          status: SyncStatus.SUCCEEDED,
          recordsWritten,
          completedAt: new Date(),
        },
      }),
      prisma.integration.update({
        where: { id: integration.id },
        data: { lastSyncedAt: new Date() },
      }),
    ]);
  } catch (error) {
    await prisma.syncRun.update({
      where: { id: run.id },
      data: {
        status: SyncStatus.FAILED,
        completedAt: new Date(),
        errorMessage:
          error instanceof Error ? error.message.slice(0, 4000) : "Unknown sync error.",
      },
    });
    throw error;
  }
}

const worker = new Worker<SyncJobData>(
  "platform-sync",
  (job) => processSync(job.data),
  { connection, concurrency: 3 },
);

worker.on("failed", (job, error) => {
  console.error("Platform sync job failed", {
    jobId: job?.id,
    integrationId: job?.data.integrationId,
    message: error.message,
  });
});

async function shutdown() {
  await worker.close();
  await connection.quit();
  await prisma.$disconnect();
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
