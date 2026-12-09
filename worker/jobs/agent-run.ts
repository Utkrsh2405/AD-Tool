import type { Job } from "bullmq";
import { executeAgentRun } from "@/server/agent/run";

/**
 * BullMQ processor for Bleed Agent runs. Payload: { runId }.
 *
 * REGISTRATION NEEDED (shared file, not edited here): in worker/index.ts add
 *   import { processAgentRunJob } from "./jobs/agent-run";
 *   make("agent", 1, processAgentRunJob);
 * Until then the web app still finishes queued runs itself: GET /api/agent/runs/[id] starts any run that has been
 * QUEUED for more than ~15 seconds (the claim is atomic, so the worker and the web app never both run it).
 */
export async function processAgentRunJob(job: Job<{ runId: string }>): Promise<unknown> {
  return executeAgentRun(job.data.runId);
}
