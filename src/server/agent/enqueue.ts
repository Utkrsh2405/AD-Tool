import { getQueue } from "@/server/queues";
import { redis } from "@/server/redis";
import { executeAgentRun } from "./run";

/** Queue name for agent runs (same getQueue pattern as src/server/queues.ts). */
export const AGENT_QUEUE = "agent";
export type AgentJobPayload = { runId: string };

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/** Starts the run in this process. The atomic QUEUED -> RUNNING claim in executeAgentRun makes a double start harmless. */
export function runInline(runId: string): void {
  setTimeout(() => { void executeAgentRun(runId).catch(() => undefined); }, 50);
}

/** Puts the run on the BullMQ queue; when Redis is unreachable, runs it in a background promise instead. */
export async function startRun(runId: string): Promise<"QUEUE" | "INLINE"> {
  try {
    await withTimeout(redis().ping(), 1500);
    await withTimeout(getQueue(AGENT_QUEUE).add("run", { runId } satisfies AgentJobPayload, { jobId: `agent-run-${runId}`, attempts: 1, removeOnComplete: true, removeOnFail: 500 }), 2500);
    return "QUEUE";
  } catch {
    runInline(runId);
    return "INLINE";
  }
}
