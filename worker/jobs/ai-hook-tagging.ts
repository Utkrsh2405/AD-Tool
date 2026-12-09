/**
 * AI Hooks tagging job. NOT registered yet: worker/index.ts is a shared file. To register, add to worker/index.ts:
 *
 *   import { processAiHookTagging } from "./jobs/ai-hook-tagging";
 *   ...inside main(), next to the other make(...) calls:
 *   make("ai-hook-tagging", 1, processAiHookTagging as unknown as Processor);
 *
 * (The queue name is exported as TAGGING_QUEUE from src/server/ai-hooks/runner.ts; QUEUE_NAMES is a closed list.)
 * Without it, "Run tagging" still works: the page falls back to tagging a small batch inline when the queue is unreachable,
 * but a queued job would wait until the worker is registered.
 */
import type { Job } from "bullmq";
import { runTaggingForOrg } from "@/server/ai-hooks/runner";

export interface AiHookTaggingPayload {
  orgId: string;
  userId?: string;
}

export async function processAiHookTagging(job: Job<AiHookTaggingPayload>) {
  const { orgId, userId } = job.data;
  return runTaggingForOrg(orgId, { userId: userId ?? null });
}
