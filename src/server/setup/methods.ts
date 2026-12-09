"use server";

import type { ActionResult, SaveMethodsInput } from "@/lib/auth-setup/contract";
import { logAudit } from "@/server/audit";
import { DEFAULT_METHODS, getSetting, resolveEmailProvider, resolveGoogleCreds, setSetting } from "@/server/settings/store";
import { fail, isProd, withAdmin } from "./lib";

export async function saveAuthMethods(input: SaveMethodsInput): Promise<ActionResult> {
  return withAdmin(async (a) => {
    const otpAs = input.emailOtp && (input.otpAs === "LOGIN" || input.otpAs === "SECOND_FACTOR") ? input.otpAs : "OFF";
    const next = { password: !!input.password, emailOtp: otpAs !== "OFF", google: !!input.google, otpAs } as const;
    if (!next.password && !next.google && otpAs !== "LOGIN") return fail("Keep at least one way to sign in switched on, or nobody could get in.");
    if (otpAs === "SECOND_FACTOR" && !next.password) return fail("An extra code after the password needs the password option to be on.");
    if (next.emailOtp && isProd()) {
      if (!(await resolveEmailProvider())) return fail("Email codes need an email service. Add your Resend details first.");
      if (!(await getSetting("email.verifiedAt"))) return fail("Send yourself a test email first and make sure it arrives. Email codes stay off until that works, or a wrong email key could lock everyone out.");
    }
    if (next.google && !(await resolveGoogleCreds())) return fail("Add your Google Client ID and secret first, then switch Google sign-in on.");
    const before = { ...DEFAULT_METHODS, ...(await getSetting("auth.methods")) };
    await setSetting("auth.methods", { ...next }, a.userId);
    await logAudit({ orgId: a.orgId, userId: a.userId, action: "auth.methods.changed", entity: "setting", entityId: "auth.methods", before, after: { ...next } });
    return { ok: true, data: undefined };
  });
}
