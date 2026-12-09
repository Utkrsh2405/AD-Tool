"use server";

import { randomInt } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import type { ActionResult, RequestCodeData, RequestCodePurpose } from "@/lib/auth-setup/contract";
import { issueCode, normalizeEmail } from "@/server/auth/otp";
import { clientIp, hashKey, limitAuthAction } from "@/server/auth/rate-limit";
import { isSignInAllowed } from "@/server/auth/policy";
import { DEFAULT_METHODS, getSetting } from "@/server/settings/store";
import { sendLoginEmail } from "@/server/notify";
import { db } from "@/server/db";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const GENERIC_COOLDOWN = 60;

/**
 * Emails a 6-digit code. The answer is the same whether or not the email has an account, so nobody can
 * use this to find out who is registered.
 */
export async function requestLoginCode(email: string, purpose: RequestCodePurpose = "LOGIN"): Promise<ActionResult<RequestCodeData>> {
  const e = normalizeEmail(String(email ?? ""));
  if (!EMAIL_RE.test(e) || e.length > 320) return { ok: false, error: "Please enter a valid email address.", fieldErrors: { email: "Enter a valid email address." } };
  const ip = clientIp(await headers());
  const rl = await limitAuthAction("reqcode", e, ip, { perEmail: 6, perIp: 30, windowSec: 600 });
  if (!rl.ok) return { ok: false, error: "Too many tries. Please wait a little and try again.", retryAfterSec: rl.retryAfterSec };

  const generic: ActionResult<RequestCodeData> = { ok: true, data: { sent: true, cooldownSec: GENERIC_COOLDOWN } };
  try {
    const methods = { ...DEFAULT_METHODS, ...(await getSetting("auth.methods")) };
    let eligible = false;
    if (purpose === "LOGIN") eligible = methods.emailOtp && methods.otpAs !== "OFF" && (await isSignInAllowed(e)).allowed;
    else if (purpose === "RESET") eligible = !!(await db.user.findUnique({ where: { email: e }, select: { id: true } }));
    else eligible = (await isSignInAllowed(e)).allowed;
    if (!eligible) {
      // Dev only: show a decoy code so the on-screen banner is not a signal that an account exists.
      if (process.env.NODE_ENV === "development") return { ok: true, data: { sent: true, cooldownSec: GENERIC_COOLDOWN, devCode: String(randomInt(0, 1_000_000)).padStart(6, "0") } };
      return generic;
    }

    const ipHash = hashKey(ip);
    const work = async () => {
      const issued = await issueCode({ email: e, purpose, ipHash });
      if (!issued.ok) return null; // a code is already on its way; same answer
      return sendLoginEmail(e, issued.code, purpose);
    };
    if (process.env.NODE_ENV === "development") {
      const sent = await work();
      if (sent?.devCode) return { ok: true, data: { sent: true, cooldownSec: GENERIC_COOLDOWN, devCode: sent.devCode } };
      return generic;
    }
    // Issue and send after the response so eligible and ineligible emails answer in the same time.
    after(() => work().catch(() => null));
    return generic;
  } catch {
    return generic;
  }
}
