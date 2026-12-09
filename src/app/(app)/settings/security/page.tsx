import type { Metadata } from "next";
import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { isPlatformAdmin } from "@/server/setup/actor";
import { getPublicSettings } from "@/server/settings/store";
import { getAppOrigin, isLocalOrigin, originChanged, redirectUris } from "@/server/url";
import { PageHeader } from "@/components/ui/page-header";
import { SecurityPanel } from "@/components/settings-security/security-panel";
import { ChangePasswordCard } from "@/components/settings-security/change-password-card";

export const metadata: Metadata = { title: "Sign-in & security" };
export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const ctx = await requireOrgContext();
  const user = await db.user.findUnique({ where: { id: ctx.userId }, select: { email: true, passwordHash: true } });
  const isAdmin = await isPlatformAdmin(ctx.userId);
  const admin = isAdmin
    ? {
        settings: await getPublicSettings(),
        uris: await redirectUris(),
        change: await originChanged(),
        local: await isLocalOrigin(),
        origin: await getAppOrigin(),
      }
    : null;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Sign-in & security" description="Choose how people sign in, and keep your own account safe." />
      {admin ? (
        <SecurityPanel settings={admin.settings} uris={admin.uris} changed={admin.change} isLocal={admin.local} />
      ) : (
        <p className="rounded-lg border border-border bg-surface2 px-4 py-3 text-sm text-muted">Only the account that set up this app can change how everyone signs in. You can still change your own password below.</p>
      )}
      <ChangePasswordCard email={user?.email ?? ""} hasPassword={!!user?.passwordHash} />
    </div>
  );
}
