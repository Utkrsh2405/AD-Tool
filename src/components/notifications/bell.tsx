"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { getUnreadNotificationCount } from "@/app/(app)/notifications/actions";

/** Header bell with unread badge. Refreshes on navigation and every 2 minutes. */
export function NotificationBell({ initial }: { initial: number }) {
  const pathname = usePathname();
  const [count, setCount] = useState(initial);
  // The layout re-renders with a fresh count after router.refresh() (mark read), so follow the prop.
  useEffect(() => { setCount(initial); }, [initial]);
  useEffect(() => {
    let live = true;
    const load = () => getUnreadNotificationCount().then((n) => { if (live) setCount(n); }).catch(() => {});
    load();
    const t = window.setInterval(load, 120_000);
    return () => { live = false; window.clearInterval(t); };
  }, [pathname]);
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";
  return (
    <Link href="/notifications" aria-label={label} className="relative rounded-lg p-2 text-muted transition-colors hover:bg-surface2 hover:text-fg">
      <Bell size={18} />
      {count > 0 && (
        <span aria-hidden className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
