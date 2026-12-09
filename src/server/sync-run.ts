import type { Platform, SyncKind } from "@prisma/client";
import { db } from "./db";

/** SyncRun rows drive the onboarding progress bar and the "last synced" badges. */
export async function startSyncRun(orgId: string, platform: Platform, connectionId: string, kind: SyncKind) {
  return db.syncRun.create({
    data: { orgId, platform, connectionId, kind, status: "RUNNING", startedAt: new Date() },
  });
}

export async function setProgress(id: string, progressPct: number, rowsDelta = 0) {
  await db.syncRun.update({
    where: { id },
    data: { progressPct: Math.min(99, Math.max(0, Math.round(progressPct))), rowsUpserted: { increment: rowsDelta } },
  });
}

export async function finishSyncRun(id: string, ok: boolean, error?: string, cursor?: object) {
  await db.syncRun.update({
    where: { id },
    data: {
      status: ok ? "SUCCESS" : "FAILED",
      progressPct: ok ? 100 : undefined,
      error: error ?? null,
      cursor: cursor ?? undefined,
      finishedAt: new Date(),
    },
  });
}

export async function markRateLimited(id: string, message: string) {
  await db.syncRun.update({ where: { id }, data: { status: "RATE_LIMITED", error: message } });
}
