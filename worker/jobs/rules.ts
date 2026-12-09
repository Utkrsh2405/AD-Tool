import type { Job } from "bullmq";
import type { RulesJobPayload } from "@/server/queues";
import { evaluateOrgRules } from "@/server/rules/evaluate";

// RateLimitError thrown by platform calls propagates; worker/index.ts delays the job.
export async function processRulesJob(job: Job<RulesJobPayload>): Promise<unknown> {
  return evaluateOrgRules(job.data.orgId);
}
