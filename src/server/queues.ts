import { Queue } from "bullmq";
import type { Platform, SyncKind } from "@prisma/client";
import { redis } from "./redis";

/** One queue per platform so each gets its own rate-limit lane; one for webhooks. */
export const QUEUE_NAMES = {
  SHOPIFY: "sync-shopify",
  META: "sync-meta",
  GOOGLE: "sync-google",
  WEBHOOK: "webhook",
  SCHEDULER: "scheduler",
  CATALOG: "catalog",
  RULES: "rules",
  REPORTS: "reports",
} as const;

export interface SyncJobPayload {
  connectionId: string;
  orgId: string;
  kind: SyncKind; // BACKFILL | INTRADAY | NIGHTLY
  syncRunId?: string;
  /** Override window for backfill (days). */
  days?: number;
}
export interface WebhookJobPayload {
  webhookEventId: string;
}

const queues = new Map<string, Queue>();
export function getQueue(name: string): Queue {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: redis(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 500,
        removeOnFail: 2000,
      },
    });
    queues.set(name, q);
  }
  return q;
}

export const syncQueueFor = (p: Platform) =>
  getQueue(p === "SHOPIFY" ? QUEUE_NAMES.SHOPIFY : p === "META" ? QUEUE_NAMES.META : QUEUE_NAMES.GOOGLE);

export async function enqueueSync(platform: Platform, payload: SyncJobPayload) {
  // jobId dedupes identical in-flight work (e.g. repeated clicks / overlapping schedules)
  const jobId = `${payload.connectionId}:${payload.kind}:${payload.syncRunId ?? "auto"}`;
  return syncQueueFor(platform).add(payload.kind, payload, { jobId });
}

export async function enqueueWebhook(payload: WebhookJobPayload) {
  return getQueue(QUEUE_NAMES.WEBHOOK).add("process", payload, { jobId: payload.webhookEventId });
}

export type CatalogJobPayload =
  | { kind: "refresh-org"; orgId: string }
  | { kind: "push-set"; setId: string; force?: boolean }
  | { kind: "map-items"; catalogId: string };

export async function enqueueCatalog(p: CatalogJobPayload, opts?: { delayMs?: number }) {
  const jobId =
    p.kind === "refresh-org" ? `refresh-org:${p.orgId}:${Math.floor(Date.now() / 60_000)}` // per-minute window: an event during a running job still schedules a new run
       : p.kind === "map-items" ? `map-items:${p.catalogId}` : undefined;
  return getQueue(QUEUE_NAMES.CATALOG).add(p.kind, p, {
    delay: opts?.delayMs,
    // Fixed jobIds must be freed on completion/failure or later enqueues would be ignored as duplicates.
    ...(jobId ? { jobId, removeOnComplete: true, removeOnFail: true } : {}),
  });
}

// Phase 5: automation rules + reports
export type RulesJobPayload = { orgId: string };
export type ReportsJobPayload = { kind: "run"; runId: string } | { kind: "due" };

export async function enqueueRules(orgId: string) {
  // 5-minute window so overlapping schedules / clicks do not double-evaluate.
  return getQueue(QUEUE_NAMES.RULES).add("evaluate", { orgId } satisfies RulesJobPayload, {
    jobId: `rules:${orgId}:${Math.floor(Date.now() / 300_000)}`,
    removeOnComplete: true,
    removeOnFail: true,
  });
}

export async function enqueueReportRun(runId: string) {
  return getQueue(QUEUE_NAMES.REPORTS).add("run", { kind: "run", runId } satisfies ReportsJobPayload, {
    jobId: `report-run-${runId}`,
  });
}

export async function enqueueDueReports() {
  return getQueue(QUEUE_NAMES.REPORTS).add("due", { kind: "due" } satisfies ReportsJobPayload, {
    jobId: `reports-due-${Math.floor(Date.now() / 60_000)}`,
    removeOnComplete: true,
    removeOnFail: true,
  });
}
