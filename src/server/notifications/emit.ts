/**
 * Notification API for other modules.
 *
 *   import { emitNotification } from "@/server/notifications/emit";
 *   await emitNotification({ orgId, type: "ALERT", entityType: "CAMPAIGN", entityId: id,
 *     title: "Summer Sale spent 80% of its budget", body: "Check it before it runs out.",
 *     dedupeKey: `budget80:${id}:2026-12-06` });
 *
 * - type: ALERT | WARNING | ACTIVITY | USER_ACTIVITY.
 * - entityType: ACCOUNT | AD | ADSET | CAMPAIGN | CATALOG | CREATIVE | BILLING.
 * - dedupeKey: when given, calling again with the same key for the org is a no-op (returns created:false).
 * - userId omitted = shown to every member of the org (read state is then shared).
 * - Never throws for DB problems or duplicates (returns created:false) so a notification can never break the
 *   calling job. It does throw for programmer errors (empty title, unknown type/entity).
 * - Write plain English; no technical jargon in title/body.
 */
import { db } from "@/server/db";
import { normalizeNotification, type NotificationInput } from "./pure";

export type { NotificationInput } from "./pure";

export async function emitNotification(input: NotificationInput): Promise<{ created: boolean; id?: string }> {
  const data = normalizeNotification(input);
  try {
    if (data.dedupeKey) {
      const hit = await db.notification.findUnique({ where: { orgId_dedupeKey: { orgId: data.orgId, dedupeKey: data.dedupeKey } }, select: { id: true } });
      if (hit) return { created: false, id: hit.id };
    }
    const row = await db.notification.create({ data: { ...data, payload: input.payload ? (input.payload as object) : undefined }, select: { id: true } });
    return { created: true, id: row.id };
  } catch {
    return { created: false };
  }
}
