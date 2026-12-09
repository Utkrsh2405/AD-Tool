"use server";

import { headers } from "next/headers";
import type { ActionResult, PasswordLoginData } from "@/lib/auth-setup/contract";
import { checkPasswordLogin } from "@/server/auth/credentials";
import { issueCode } from "@/server/auth/otp";
import { signPendingToken } from "@/server/auth/pending";
import { clientIp, hashKey } from "@/server/auth/rate-limit";
import { DEFAULT_METHODS, getSetting } from "@/server/settings/store";
import { sendLoginEmail } from "@/server/notify";

const BAD = "That email and password do not match. Please check and try again.";

function mins(sec?: number) {
  const m = Math.max(1, Math.ceil((sec ?? 60) / 60));
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** Step 1 of password sign-in. Step 2 (if needed) happens in the UI via signIn("password", ...). */
export async function startPasswordLogin(email: string, password: string): Promise<ActionResult<PasswordLoginData>> {
  const e = String(email ?? "").trim().toLowerCase();
  const methods = { ...DEFAULT_METHODS, ...(await getSetting("auth.methods")) };
  if (!methods.password) return { ok: false, error: BAD };
  const ip = clientIp(await headers());
  const r = await checkPasswordLogin(e, String(password ?? ""), ip);
  if (!r.ok) {
    if (r.code === "rate_limited") return { ok: false, error: `Too many tries. Please wait ${mins(r.retryAfterSec)} and try again.`, retryAfterSec: r.retryAfterSec };
    return { ok: false, error: BAD };
  }
  const second = methods.emailOtp && methods.otpAs === "SECOND_FACTOR";
  if (!second) return { ok: true, data: { needsCode: false } };

  const pending = signPendingToken(r.user.id, r.user.email);
  const issued = await issueCode({ email: r.user.email, purpose: "LOGIN", ipHash: hashKey(ip) });
  if (!issued.ok) return { ok: true, data: { needsCode: true, pending } }; // earlier code is still valid
  const sent = await sendLoginEmail(r.user.email, issued.code, "LOGIN");
  if (!sent.ok) return { ok: false, error: sent.reason ?? "We could not email your code. Please try again." };
  return { ok: true, data: { needsCode: true, pending, devCode: process.env.NODE_ENV === "development" ? sent.devCode : undefined } };
}
