import type { NotificationEntity, NotificationType } from "@prisma/client";

export const NOTIFICATION_TYPES: NotificationType[] = ["ALERT", "WARNING", "ACTIVITY", "USER_ACTIVITY"];
export const NOTIFICATION_ENTITIES: NotificationEntity[] = ["ACCOUNT", "AD", "ADSET", "CAMPAIGN", "CATALOG", "CREATIVE", "BILLING"];

export interface NotificationInput {
  orgId: string;
  type: NotificationType;
  entityType: NotificationEntity;
  title: string;
  /** Plain-English detail. */
  body?: string;
  entityId?: string | null;
  /** null/undefined = visible to everyone in the org. */
  userId?: string | null;
  payload?: Record<string, unknown> | null;
  /** Same key for the same org = only one notification is ever created (use e.g. `stoploss:<productId>:<yyyy-mm-dd>`). */
  dedupeKey?: string | null;
}

/** Trims/limits fields so a noisy caller cannot bloat the table. Throws on empty title. */
export function normalizeNotification(i: NotificationInput) {
  const title = i.title.trim().slice(0, 140);
  if (!title) throw new Error("Notification title is required");
  if (!NOTIFICATION_TYPES.includes(i.type)) throw new Error(`Unknown notification type ${i.type}`);
  if (!NOTIFICATION_ENTITIES.includes(i.entityType)) throw new Error(`Unknown notification entity ${i.entityType}`);
  return {
    orgId: i.orgId,
    userId: i.userId ?? null,
    type: i.type,
    entityType: i.entityType,
    entityId: i.entityId ?? null,
    title,
    body: (i.body ?? "").trim().slice(0, 600),
    dedupeKey: i.dedupeKey?.trim().slice(0, 200) || null,
  };
}

export const TYPE_LABEL: Record<NotificationType, string> = { ALERT: "Alert", WARNING: "Warning", ACTIVITY: "Activity", USER_ACTIVITY: "User activity" };
export const ENTITY_LABEL: Record<NotificationEntity, string> = { ACCOUNT: "Account", AD: "Ad", ADSET: "Adset", CAMPAIGN: "Campaign", CATALOG: "Catalog", CREATIVE: "Creative", BILLING: "Billing" };
