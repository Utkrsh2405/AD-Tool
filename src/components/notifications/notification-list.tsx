"use client";
import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, Bell, CheckCheck, Activity, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import { Tabs } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { markAllNotificationsRead, markNotificationsRead } from "@/app/(app)/notifications/actions";
import { ENTITY_LABEL, NOTIFICATION_ENTITIES, TYPE_LABEL, NOTIFICATION_TYPES } from "@/server/notifications/pure";

type Type = (typeof NOTIFICATION_TYPES)[number];
type Entity = (typeof NOTIFICATION_ENTITIES)[number];
export interface NotificationItem { id: string; type: Type; entityType: Entity; title: string; body: string; createdAt: string; read: boolean }

const ICON = { ALERT: AlertCircle, WARNING: AlertTriangle, ACTIVITY: Activity, USER_ACTIVITY: UserRound } as const;
const TONE = { ALERT: "bg-danger/10 text-danger", WARNING: "bg-warning/10 text-warning", ACTIVITY: "bg-accent/10 text-accent", USER_ACTIVITY: "bg-surface2 text-muted" } as const;

export function NotificationList({ items, type, entity, unread }: { items: NotificationItem[]; type: Type | "ALL"; entity: Entity | null; unread: Record<string, number> }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const total = Object.values(unread).reduce((a, b) => a + b, 0);

  function go(next: { type?: string; entity?: string | null }) {
    const q = new URLSearchParams();
    const t = next.type ?? type;
    const e = next.entity === undefined ? entity : next.entity;
    if (t && t !== "ALL") q.set("type", t);
    if (e) q.set("entity", e);
    router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false });
  }
  const count = (n: number) => (n > 0 ? <span className="ml-1.5 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-accentFg">{n}</span> : null);
  const tabs = [
    { id: "ALL", label: <>All{count(total)}</> },
    ...NOTIFICATION_TYPES.map((t) => ({ id: t, label: <>{TYPE_LABEL[t]}{count(unread[t] ?? 0)}</> })),
  ];

  function markOne(id: string) {
    start(async () => { await markNotificationsRead([id]); router.refresh(); });
  }
  function markAll() {
    start(async () => {
      try { const r = await markAllNotificationsRead(); toast.success(r.count ? `Marked ${r.count} as read` : "Everything is already read"); router.refresh(); }
      catch { toast.error("Could not update notifications. Please try again."); }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs label="Notification type" items={tabs} value={type} onChange={(id) => go({ type: id })} className="min-w-0 flex-1" />
        <Button variant="secondary" onClick={markAll} disabled={pending || total === 0} aria-label="Mark all notifications as read"><CheckCheck size={16} /> Mark all read</Button>
      </div>
      <div role="group" aria-label="Filter by what it is about" className="flex flex-wrap gap-1.5">
        {NOTIFICATION_ENTITIES.map((e) => (
          <button key={e} type="button" aria-pressed={entity === e} onClick={() => go({ entity: entity === e ? null : e })}
            className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", entity === e ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-fg")}>
            {ENTITY_LABEL[e]}
          </button>
        ))}
      </div>
      {items.length === 0 ? (
        <EmptyState icon={Bell} title="You are all caught up" description={type === "ALL" && !entity ? "Alerts about budgets, accounts and catalogs will show up here when something needs a look." : "Nothing matches these filters. Try another tab or clear the chip."} />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card" aria-label="Notifications">
          {items.map((n) => {
            const Icon = ICON[n.type];
            return (
              <li key={n.id} className={cn("flex items-start gap-3 p-4", !n.read && "bg-accent/5")}>
                <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", TONE[n.type])}><Icon size={16} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <p className={cn("text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</p>
                    {!n.read && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Unread" />}
                  </div>
                  {n.body && <p className="mt-0.5 text-sm text-muted">{n.body}</p>}
                  <p className="mt-1 text-xs text-muted">{ENTITY_LABEL[n.entityType]} &middot; {TYPE_LABEL[n.type]} &middot; {timeAgo(n.createdAt)}</p>
                </div>
                {!n.read && <Button variant="ghost" className="shrink-0 px-2 py-1 text-xs" disabled={pending} onClick={() => markOne(n.id)} aria-label={`Mark ${n.title} as read`}>Mark read</Button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
