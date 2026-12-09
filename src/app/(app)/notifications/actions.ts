"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { markAllRead, markRead, unreadCount } from "@/server/notifications/list";

export async function markNotificationsRead(ids: string[]): Promise<{ ok: boolean }> {
  const ctx = await requireOrgContext();
  await markRead(ctx.orgId, ctx.userId, ids.slice(0, 200));
  revalidatePath("/notifications");
  return { ok: true };
}

export async function markAllNotificationsRead(): Promise<{ ok: boolean; count: number }> {
  const ctx = await requireOrgContext();
  const count = await markAllRead(ctx.orgId, ctx.userId);
  revalidatePath("/notifications");
  return { ok: true, count };
}

export async function getUnreadNotificationCount(): Promise<number> {
  const ctx = await requireOrgContext();
  return unreadCount(ctx.orgId, ctx.userId);
}
