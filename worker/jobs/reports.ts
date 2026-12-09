import type { Job } from "bullmq";
import type { ReportsJobPayload } from "@/server/queues";
import { runDueSchedules, runReport } from "@/server/reports/schedule";

export async function processReportsJob(job: Job<ReportsJobPayload>): Promise<unknown> {
  const p = job.data;
  if (p.kind === "run") {
    await runReport(p.runId);
    return { runId: p.runId };
  }
  return runDueSchedules(new Date().toISOString());
}
