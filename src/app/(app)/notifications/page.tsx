import { requireOrgContext } from "@/server/session";
import { ensureDemoNotifications } from "@/server/notifications/demo";
import { listNotifications, unreadByType } from "@/server/notifications/list";
import { NOTIFICATION_ENTITIES, NOTIFICATION_TYPES } from "@/server/notifications/pure";
import { PageHeader } from "@/components/ui/page-header";
import { NotificationList } from "@/components/notifications/notification-list";

export const dynamic = "force-dynamic";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;
  await ensureDemoNotifications(ctx.orgId);
  const type = NOTIFICATION_TYPES.find((t) => t === sp.type);
  const entity = NOTIFICATION_ENTITIES.find((e) => e === sp.entity);
  const [rows, unread] = await Promise.all([
    listNotifications(ctx.orgId, ctx.userId, { type, entity }),
    unreadByType(ctx.orgId, ctx.userId),
  ]);
  const items = rows.map((n) => ({
    id: n.id, type: n.type, entityType: n.entityType, title: n.title, body: n.body,
    createdAt: n.createdAt.toISOString(), read: !!n.readAt,
  }));
  return (
    <div>
      <PageHeader title="Notifications" description="Things that need your attention, and a log of what changed in your accounts." />
      <NotificationList items={items} type={type ?? "ALL"} entity={entity ?? null} unread={unread} />
    </div>
  );
}
