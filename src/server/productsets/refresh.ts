import { enqueueCatalog } from "@/server/queues";

/** Debounced per org: BullMQ ignores an add with a jobId that is still waiting/delayed, so bursts coalesce. */
export async function scheduleSetRefresh(orgId: string): Promise<void> {
  await enqueueCatalog({ kind: "refresh-org", orgId }, { delayMs: 60_000 });
}
