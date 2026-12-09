"use server";

import { headers } from "next/headers";
import type { ActionResult, RequestCodePurpose } from "@/lib/auth-setup/contract";
import { normalizeEmail, verifyCode } from "@/server/auth/otp";
import { clientIp, limitAuthAction } from "@/server/auth/rate-limit";

/**
 * Pre-check for steps that are not a sign-in. LOGIN codes are refused here on purpose: they are
 * single-use and are verified only inside signIn. NOTE: a successful check consumes the code, so use
 * this only where the code is not needed again (the reset form uses completePasswordReset instead).
 */
export async function verifyLoginCode(email: string, code: string, purpose: RequestCodePurpose): Promise<ActionResult<{ verified: true }>> {
  const e = normalizeEmail(String(email ?? ""));
  const c = String(code ?? "").replace(/\s+/g, "");
  if (purpose === "LOGIN") return { ok: false, error: "Use the sign-in form to enter this code." };
  if (!/^\d{6}$/.test(c)) return { ok: false, error: "Enter the 6-digit code from your email." };
  const rl = await limitAuthAction("verifycode", e, clientIp(await headers()), { perEmail: 15, perIp: 60, windowSec: 900 });
  if (!rl.ok) return { ok: false, error: "Too many tries. Please wait a little and try again.", retryAfterSec: rl.retryAfterSec };
  const v = await verifyCode({ email: e, purpose, code: c });
  if (!v.ok) return { ok: false, error: v.reason === "too_many_attempts" ? "Too many wrong codes. Ask for a new one." : "That code is not right or has expired." };
  return { ok: true, data: { verified: true } };
}
