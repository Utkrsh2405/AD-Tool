import type { NotificationEntity, NotificationType, Prisma } from "@prisma/client";
import { db } from "@/server/db";

export interface NotificationFilter {
  type?: NotificationType;
  entity?: NotificationEntity;
  unreadOnly?: boolean;
}

const visible = (orgId: string, userId: string): Prisma.NotificationWhereInput => ({ orgId, OR: [{ userId: null }, { userId }] });

export async function listNotifications(orgId: string, userId: string, f: NotificationFilter = {}, take = 100) {
  return db.notification.findMany({
    where: { ...visible(orgId, userId), ...(f.type && { type: f.type }), ...(f.entity && { entityType: f.entity }), ...(f.unreadOnly && { readAt: null }) },
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function unreadCount(orgId: string, userId: string): Promise<number> {
  return db.notification.count({ where: { ...visible(orgId, userId), readAt: null } });
}

/** Unread counts per type (for tab badges). */
export async function unreadByType(orgId: string, userId: string): Promise<Record<string, number>> {
  const rows = await db.notification.groupBy({ by: ["type"], where: { ...visible(orgId, userId), readAt: null }, _count: { _all: true } });
  return Object.fromEntries(rows.map((r) => [r.type, r._count._all]));
}

export async function markRead(orgId: string, userId: string, ids: string[]) {
  if (!ids.length) return 0;
  const r = await db.notification.updateMany({ where: { ...visible(orgId, userId), id: { in: ids }, readAt: null }, data: { readAt: new Date() } });
  return r.count;
}

export async function markAllRead(orgId: string, userId: string) {
  const r = await db.notification.updateMany({ where: { ...visible(orgId, userId), readAt: null }, data: { readAt: new Date() } });
  return r.count;
}
