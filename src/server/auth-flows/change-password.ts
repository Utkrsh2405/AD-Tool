"use server";

import { headers } from "next/headers";
import type { ActionResult } from "@/lib/auth-setup/contract";
import { auth } from "@/server/auth";
import { checkPasswordStrength, hashPassword, verifyPassword } from "@/server/auth/password";
import { clientIp, limitAuthAction } from "@/server/auth/rate-limit";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";

/** Signed-in user changes their own password. All sessions are signed out (sessionVersion + 1). */
export async function changePassword(input: { currentPassword: string; newPassword: string }): Promise<ActionResult> {
  const s = await auth();
  const uid = (s?.user as { id?: string } | undefined)?.id;
  if (!uid) return { ok: false, error: "Please sign in first." };
  const user = await db.user.findUnique({ where: { id: uid } });
  if (!user) return { ok: false, error: "Please sign in first." };
  const rl = await limitAuthAction("chgpw", user.email, clientIp(await headers()), { perEmail: 10, perIp: 40, windowSec: 900 });
  if (!rl.ok) return { ok: false, error: "Too many tries. Please wait a little and try again.", retryAfterSec: rl.retryAfterSec };
  const cur = String(input?.currentPassword ?? "");
  const nw = String(input?.newPassword ?? "");
  if (!user.passwordHash) return { ok: false, error: "This account has no password yet. Sign out and use Forgot password to create one." };
  if (!(await verifyPassword(cur, user.passwordHash))) return { ok: false, error: "Your current password is not right.", fieldErrors: { currentPassword: "Not right. Try again." } };
  const strength = checkPasswordStrength(nw, { email: user.email });
  if (!strength.ok) return { ok: false, error: strength.tip, fieldErrors: { newPassword: strength.tip } };
  if (nw === cur) return { ok: false, error: "Pick a new password, not the one you use now.", fieldErrors: { newPassword: "Must be different." } };
  await db.user.update({ where: { id: uid }, data: { passwordHash: await hashPassword(nw), passwordUpdatedAt: new Date(), sessionVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null } });
  const m = await db.membership.findFirst({ where: { userId: uid }, orderBy: { id: "asc" } });
  if (m) await logAudit({ orgId: m.orgId, userId: uid, action: "auth.password.changed", entity: "User", entityId: uid });
  return { ok: true, data: undefined };
}
