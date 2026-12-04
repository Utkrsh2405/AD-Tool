import { Queue } from "bullmq";
import IORedis from "ioredis";

export type SyncResource =
  | "all"
  | "orders"
  | "products"
  | "insights"
  | "reconcile";
export type SyncJobData = {
  integrationId: string;
  resource: SyncResource;
};

function createRedisConnection() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL must be configured.");
  return new IORedis(url, { maxRetriesPerRequest: null });
}

let queue: Queue<SyncJobData> | undefined;

function getSyncQueue() {
  queue ??= new Queue<SyncJobData>("platform-sync", {
    connection: createRedisConnection(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: 100,
      removeOnFail: 500,
    },
  });
  return queue;
}

export async function enqueueIntegrationSync(
  integrationId: string,
  resource: SyncResource = "all",
  jobId?: string,
) {
  await getSyncQueue().add(
    "integration-sync",
    { integrationId, resource },
    { jobId },
  );
}

export async function scheduleIntegrationSync(integrationId: string) {
  await getSyncQueue().upsertJobScheduler(
    `periodic-${integrationId}`,
    { every: 15 * 60 * 1000 },
    {
      name: "integration-sync",
      data: { integrationId, resource: "all" },
    },
  );
  await getSyncQueue().upsertJobScheduler(
    `nightly-${integrationId}`,
    { pattern: "0 2 * * *", tz: "UTC" },
    {
      name: "integration-sync",
      data: { integrationId, resource: "reconcile" },
    },
  );
}
