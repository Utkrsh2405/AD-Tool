import type { Prisma } from "@prisma/client";
import { db } from "./db";

/** Records every write to an ad platform (and other sensitive actions). Never throws. */
export async function logAudit(e: {
  orgId: string;
  userId?: string | null;
  action: string; // e.g. "meta.campaign.pause", "rule.applied", "campaign.published"
  entity?: string;
  entityId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}) {
  try {
    await db.auditLog.create({
      data: {
        orgId: e.orgId,
        userId: e.userId ?? null,
        action: e.action,
        entity: e.entity,
        entityId: e.entityId,
        before: e.before,
        after: e.after,
      },
    });
  } catch (err) {
    console.error("[audit] failed to write", err instanceof Error ? err.message : err);
  }
}
