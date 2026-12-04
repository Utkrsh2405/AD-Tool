import { Queue } from "bullmq";
import IORedis from "ioredis";

export const AUTOMATION_QUEUE = "automation";

export type AutomationJobData =
  | { kind: "evaluate-rules"; ruleId?: string }
  | { kind: "refresh-product-sets"; workspaceId: string };

let queue: Queue<AutomationJobData> | undefined;

export function getAutomationQueue() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL must be configured.");
  queue ??= new Queue<AutomationJobData>(AUTOMATION_QUEUE, {
    connection: new IORedis(url, { maxRetriesPerRequest: null }),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 10_000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });
  return queue;
}

export async function enqueueAutomationJob(data: AutomationJobData) {
  // A stable job ID collapses repeated refresh requests for a workspace while one is waiting.
  const jobId = data.kind === "refresh-product-sets" ? `refresh-product-sets-${data.workspaceId}` : undefined;
  await getAutomationQueue().add(data.kind, data, jobId ? { jobId, removeOnComplete: true, removeOnFail: true } : undefined);
}

export async function scheduleRuleEvaluation() {
  await getAutomationQueue().upsertJobScheduler(
    "hourly-rule-evaluation",
    { pattern: "5 * * * *", tz: "UTC" },
    { name: "evaluate-rules", data: { kind: "evaluate-rules" } },
  );
}
