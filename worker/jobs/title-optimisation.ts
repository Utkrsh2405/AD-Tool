/**
 * AI title optimisation job. NOT registered yet: worker/index.ts is a shared file. To register, add to worker/index.ts:
 *
 *   import { processTitleOptimisation } from "./jobs/title-optimisation";
 *   ...inside main(), next to the other make(...) calls:
 *   make("title-optimisation", 1, processTitleOptimisation as unknown as Processor);
 *
 * (Queue name is TITLE_QUEUE in src/server/catalog-manager/titles/runner.ts.) Without it, "Generate" still works:
 * when the queue is unreachable the app runs the batch inline; a queued job would wait until this is registered.
 */
import type { Job } from "bullmq";
import { runTitleJob, type TitleRunPayload } from "@/server/catalog-manager/titles/runner";

export async function processTitleOptimisation(job: Job<TitleRunPayload>) {
  return runTitleJob(job.data);
}
