import { DelayedError, Worker, type Job, type Processor } from "bullmq";
import { redis } from "@/server/redis";
import { db } from "@/server/db";
import { getQueue, QUEUE_NAMES } from "@/server/queues";
import { RateLimitError } from "@/lib/rate-limit";
import { processSync as syncShopify } from "./jobs/sync-shopify";
import { processSync as syncMeta } from "./jobs/sync-meta";
import { processSync as syncGoogle } from "./jobs/sync-google";
import { processWebhook } from "./jobs/webhook";
import { processCatalogJob } from "./jobs/catalog";
import { processRulesJob } from "./jobs/rules";
import { processReportsJob } from "./jobs/reports";
import { processAiHookTagging } from "./jobs/ai-hook-tagging";
import { processAgentRunJob } from "./jobs/agent-run";
import { processTitleOptimisation } from "./jobs/title-optimisation";
import { processScheduler, registerSchedules } from "./schedules";
import { startHealthServer } from "./health";

const workers: Worker[] = [];

function make(name: string, concurrency: number, proc: Processor, rateLimited = false) {
  const w: Worker = new Worker(
    name,
    async (job: Job, token?: string) => {
      try {
        return await proc(job);
      } catch (e) {
        if (rateLimited && e instanceof RateLimitError && token) {
          // Delay only this job; Worker.rateLimit would stall every tenant on the queue.
          await job.moveToDelayed(Date.now() + e.retryAfterMs, token);
          throw new DelayedError();
        }
        throw e;
      }
    },
    { connection: redis(), concurrency, lockDuration: 10 * 60_000 },
  );
  w.on("failed", (job, err) =>
    console.error(`[${name}] job ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`),
  );
  w.on("error", (err) => console.error(`[${name}] worker error: ${err.message}`));
  workers.push(w);
}

async function main() {
  // Processors are cast: their job payload types are narrower than BullMQ's generic Job.
  make(QUEUE_NAMES.SHOPIFY, 3, syncShopify as unknown as Processor, true);
  make(QUEUE_NAMES.META, 2, syncMeta as unknown as Processor, true);
  make(QUEUE_NAMES.GOOGLE, 2, syncGoogle as unknown as Processor, true);
  make(QUEUE_NAMES.WEBHOOK, 10, processWebhook as unknown as Processor);
  make(QUEUE_NAMES.CATALOG, 2, processCatalogJob as unknown as Processor, true);
  make(QUEUE_NAMES.RULES, 2, processRulesJob as unknown as Processor, true);
  make(QUEUE_NAMES.REPORTS, 2, processReportsJob as unknown as Processor, true);
  make(QUEUE_NAMES.SCHEDULER, 1, processScheduler);
  make("ai-hook-tagging", 1, processAiHookTagging as unknown as Processor);
  make("agent", 1, processAgentRunJob as unknown as Processor);
  make("title-optimisation", 1, processTitleOptimisation as unknown as Processor);
  await registerSchedules();
  const health = startHealthServer();
  console.log("[worker] started");

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return;
    closing = true;
    console.log(`[worker] ${sig}, shutting down`);
    health.close();
    await Promise.allSettled(workers.map((w) => w.close()));
    await Promise.allSettled(Object.values(QUEUE_NAMES).map((n) => getQueue(n).close()));
    await redis().quit().catch(() => undefined);
    await db.$disconnect().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error("[worker] fatal", e);
  process.exit(1);
});
