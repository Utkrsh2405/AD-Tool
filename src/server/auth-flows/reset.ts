"use server";

import { headers } from "next/headers";
import type { ActionResult, RequestCodeData } from "@/lib/auth-setup/contract";
import { requestLoginCode } from "./request-code";
import { normalizeEmail, verifyCode } from "@/server/auth/otp";
import { checkPasswordStrength, hashPassword } from "@/server/auth/password";
import { clientIp, limitAuthAction } from "@/server/auth/rate-limit";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";

export async function requestPasswordReset(email: string): Promise<ActionResult<RequestCodeData>> {
  return requestLoginCode(email, "RESET");
}

export async function completePasswordReset(input: { email: string; code: string; newPassword: string }): Promise<ActionResult> {
  const email = normalizeEmail(String(input?.email ?? ""));
  const code = String(input?.code ?? "").replace(/\s+/g, "");
  const pw = String(input?.newPassword ?? "");
  const rl = await limitAuthAction("resetdone", email, clientIp(await headers()), { perEmail: 15, perIp: 60, windowSec: 900 });
  if (!rl.ok) return { ok: false, error: "Too many tries. Please wait a little and try again.", retryAfterSec: rl.retryAfterSec };
  const strength = checkPasswordStrength(pw, { email });
  if (!strength.ok) return { ok: false, error: strength.tip, fieldErrors: { newPassword: strength.tip } };
  const v = await verifyCode({ email, purpose: "RESET", code });
  const wrong = "That code is not right or has expired. Ask for a new one.";
  if (!v.ok) return { ok: false, error: v.reason === "too_many_attempts" ? "Too many wrong codes. Ask for a new one." : wrong, fieldErrors: { code: wrong } };
  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return { ok: false, error: wrong };
  const passwordHash = await hashPassword(pw);
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordUpdatedAt: new Date(), sessionVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null },
  });
  const m = await db.membership.findFirst({ where: { userId: user.id }, orderBy: { id: "asc" } });
  if (m) await logAudit({ orgId: m.orgId, userId: user.id, action: "auth.password.reset", entity: "User", entityId: user.id });
  return { ok: true, data: undefined };
}
