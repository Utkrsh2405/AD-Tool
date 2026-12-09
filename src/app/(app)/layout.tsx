import type { ReactNode } from "react";
import { requireOrgContext } from "@/server/session";
import { auth, signOut } from "@/server/auth";
import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { HealthBanner } from "@/components/health-banner";
import { enforceSetupForApp } from "@/server/setup/gate";
import { ensureDemoNotifications } from "@/server/notifications/demo";
import { unreadCount } from "@/server/notifications/list";
import { AppShell } from "@/components/shell/app-shell";

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const early = await auth();
  await enforceSetupForApp(!!(early?.user as { id?: string } | undefined)?.id);
  const ctx = await requireOrgContext();
  const [broken, org, demo, session] = await Promise.all([
    db.connection.findMany({
      where: { orgId: ctx.orgId, status: { in: ["NEEDS_REAUTH", "ERROR"] } },
      select: { platform: true, lastError: true },
    }),
    db.organization.findUnique({ where: { id: ctx.orgId }, select: { name: true, timezone: true } }),
    orgHasDemoData(ctx.orgId).catch(() => false),
    auth(),
  ]);
  if (demo) await ensureDemoNotifications(ctx.orgId);
  const unread = await unreadCount(ctx.orgId, ctx.userId).catch(() => 0);
  return (
    <AppShell
      orgName={org?.name ?? "My brand"}
      userLabel={session?.user?.email ?? "Signed in"}
      demo={demo}
      tz={org?.timezone ?? "Asia/Kolkata"}
      unread={unread}
      signOutAction={signOutAction}
      banner={<HealthBanner broken={broken} />}
    >
      {children}
    </AppShell>
  );
}
