import type { Job } from "bullmq";
import { syncProductInsightsForOrg } from "@/server/sync/product-insights-sync";

/**
 * BullMQ processor for product-level insights. Payload: { orgId, days? } (default 30; Meta restates ~7 days).
 * RateLimitError from Meta propagates; worker/index.ts delays the job.
 *
 * REGISTRATION NEEDED (shared files, not edited here):
 *  1. src/server/queues.ts: add QUEUE_NAMES.productInsights = "product-insights" and an enqueueProductInsights(orgId, days?) helper.
 *  2. worker/index.ts: new Worker(QUEUE_NAMES.productInsights, processProductInsightsJob, { connection, concurrency: 1 }).
 *  3. worker/schedules.ts: one repeatable job per org, e.g. every 6h, calling enqueueProductInsights(org.id); also enqueue after each
 *     Meta/Google sync success.
 */
export async function processProductInsightsJob(job: Job<{ orgId: string; days?: number }>): Promise<unknown> {
  return syncProductInsightsForOrg(job.data.orgId, job.data.days ?? 30);
}
