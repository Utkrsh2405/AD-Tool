"use server";

import type { ActionResult, FinishData, RedirectUris } from "@/lib/auth-setup/contract";
import { logAudit } from "@/server/audit";
import { db } from "@/server/db";
import { DEFAULT_METHODS, getSetting, resolveEmailProvider, resolveGoogleCreds, setSetting } from "@/server/settings/store";
import { getAppOrigin, redirectUris } from "@/server/url";
import { clearSetupCookie } from "./actor";
import { fail, isProd, withAdmin } from "./lib";

export async function finishSetup(): Promise<ActionResult<FinishData>> {
  return withAdmin(async (a) => {
    if ((await getSetting("app.setup"))?.completedAt) return fail("Setup is already finished.");
    // "Skip to finish" never saves the sign-in step, so store the default it shows: email + password.
    const saved = await getSetting("auth.methods");
    const m = { ...DEFAULT_METHODS, ...(saved ?? { password: true }) };
    if (!saved) await setSetting("auth.methods", m, a.userId);
    const googleOk = m.google && !!(await resolveGoogleCreds());
    const otpLogin = m.emailOtp && m.otpAs === "LOGIN" && (!isProd() || !!(await resolveEmailProvider()));
    if (!m.password && !googleOk && !otpLogin) return fail("Choose at least one working way to sign in (step 4) before finishing.");
    const u = await db.user.findUnique({ where: { id: a.userId }, select: { passwordHash: true } });
    if (!u?.passwordHash && !googleOk) return fail("Your own account needs a password or Google sign-in. Go back to the account step.");
    await setSetting("app.setup", { completedAt: new Date().toISOString(), completedByUserId: a.userId, lastKnownOrigin: await getAppOrigin() }, a.userId);
    await clearSetupCookie();
    await logAudit({ orgId: a.orgId, userId: a.userId, action: "setup.completed", entity: "setting", entityId: "app.setup", after: { methods: { ...m } } });
    return { ok: true, data: { redirectTo: "/overview" } };
  });
}

/** Public-safe: just URLs for the current address. */
export async function getRedirectUris(): Promise<RedirectUris> {
  return redirectUris();
}
