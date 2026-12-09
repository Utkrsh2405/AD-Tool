"use server";

import type { SetupStatus } from "@/lib/auth-setup/contract";
import { db } from "@/server/db";
import { getAppOrigin, isLocalOrigin, redirectUris } from "@/server/url";
import { getPublicSettings } from "@/server/settings/store";
import { isSetupComplete } from "./gate";
import { getSetupClaimant, requireAuthAdmin } from "./actor";
import { isProd } from "./lib";

export async function getSetupStatus(): Promise<SetupStatus> {
  const complete = await isSetupComplete();
  if (complete) await requireAuthAdmin(); // after setup only owners/admins may look
  let dbOk = true;
  let hasUsers = false;
  let hasPasswordUsers = false;
  let claimableEmails: string[] = [];
  try {
    const [n, p] = await Promise.all([db.user.count(), db.user.count({ where: { passwordHash: { not: null } } })]);
    hasUsers = n > 0;
    hasPasswordUsers = p > 0;
    if (!isProd() && !complete) {
      const rows = await db.user.findMany({ where: { passwordHash: null }, select: { email: true }, orderBy: { createdAt: "asc" }, take: 8 });
      claimableEmails = rows.map((r) => r.email);
    }
  } catch {
    dbOk = false;
  }
  const claimant = await getSetupClaimant().catch(() => null);
  const prod = isProd();
  const [origin, local, uris, settings] = await Promise.all([getAppOrigin(), isLocalOrigin(), redirectUris(), getPublicSettings()]);
  return {
    complete,
    hasUsers,
    hasPasswordUsers,
    requiresSetupKey: prod,
    setupKeyMissing: prod && !process.env.SETUP_KEY,
    adminEmailRestricted: !!process.env.ADMIN_EMAIL,
    claimed: !!claimant,
    claimedEmail: claimant?.email ?? null,
    origin,
    isLocalOrigin: local,
    redirectUris: uris,
    settings,
    health: { db: dbOk, redis: !!process.env.REDIS_URL, authSecret: !!process.env.AUTH_SECRET, encryptionKey: !!process.env.ENCRYPTION_KEY_V1 },
    claimableEmails,
  };
}
