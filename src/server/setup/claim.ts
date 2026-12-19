"use server";

import type { ActionResult, ClaimInput } from "@/lib/auth-setup/contract";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { checkPasswordStrength, dummyVerify, hashPassword, verifyPassword } from "@/server/auth/password";
import { hashKey, rateLimit } from "@/server/auth/rate-limit";
import { ensureOrgForUser } from "@/server/session";
import { grantSetupCookie } from "./actor";
import { isSetupComplete } from "./gate";
import { EMAIL_RE, fail, ipOf, isProd, safeEqual } from "./lib";

export async function claimSetup(input: ClaimInput): Promise<ActionResult<{ userId: string; email: string }>> {
  try {
    if (await isSetupComplete()) return fail("Setup is already finished. Please sign in instead.");
    // Checked before anything is written: without it the sign-in cookie cannot be created.
    if (!process.env.AUTH_SECRET) return fail(isProd() ? "AUTH_SECRET is missing. Add it to your environment variables, redeploy, then try again." : "AUTH_SECRET is missing from .env. Run `npm run setup`, restart the app, then try again.");
    const email = String(input.email ?? "").trim().toLowerCase();
    const password = String(input.password ?? "");
    const name = String(input.name ?? "").trim().slice(0, 80);
    const ip = await ipOf();
    const lim = await rateLimit(`setup:claim:ip:${hashKey(ip)}`, 10, 600);
    const lim2 = await rateLimit(`setup:claim:e:${hashKey(email || "none")}`, 8, 600);
    if (!lim.ok || !lim2.ok) {
      const s = Math.max(lim.retryAfterSec, lim2.retryAfterSec);
      return fail(`Too many tries. Please wait ${s} seconds.`, { retryAfterSec: s });
    }
    if (isProd()) {
      const key = process.env.SETUP_KEY;
      if (!key) return fail("This app is not ready to be set up yet. Add a SETUP_KEY in your Vercel environment variables, redeploy, then try again.");
      if (!safeEqual(String(input.setupKey ?? ""), key)) return fail("That setup key is not right.", { fieldErrors: { setupKey: "That setup key is not right." } });
      const admin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      if (admin && admin !== email) return fail("This email is not allowed to set up this app.", { fieldErrors: { email: "This email is not allowed to set up this app." } });
    }
    const fe: Record<string, string> = {};
    if (!EMAIL_RE.test(email) || email.length > 200) fe.email = "Enter a valid email address.";
    const strength = checkPasswordStrength(password, { email });
    if (!strength.ok) fe.password = strength.tip || "Choose a stronger password.";
    if (Object.keys(fe).length) return fail("Please fix the highlighted fields.", { fieldErrors: fe });

    const existing = await db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
    let userId: string;
    if (existing) {
      if (existing.passwordHash) {
        // Resuming: the same person proves it with the password already set.
        const ok = await verifyPassword(password, existing.passwordHash);
        if (!ok) return fail("That email already has a password. Enter the same password to continue, or use another email.", { fieldErrors: { password: "Does not match the password already set for this email." } });
      }
      userId = existing.id;
      await db.user.update({
        where: { id: userId },
        data: {
          ...(existing.passwordHash ? {} : { passwordHash: await hashPassword(password), passwordUpdatedAt: new Date() }),
          ...(name ? { name } : {}),
          emailVerified: new Date(),
        },
      });
    } else {
      await dummyVerify(password);
      const u = await db.user.create({
        data: { email, name: name || null, passwordHash: await hashPassword(password), passwordUpdatedAt: new Date(), emailVerified: new Date() },
        select: { id: true },
      });
      userId = u.id;
    }
    const m = await ensureOrgForUser(userId, email);
    if (m.role !== "OWNER") await db.membership.update({ where: { id: m.id }, data: { role: "OWNER" } });
    await grantSetupCookie(userId);
    await logAudit({ orgId: m.orgId, userId, action: "setup.claimed", entity: "user", entityId: userId, after: { claimedExisting: !!existing } });
    return { ok: true, data: { userId, email } };
  } catch (e) {
    console.warn("[setup] claim failed:", e instanceof Error ? e.name : "error");
    const hint = isProd() ? "" : " Check that the database is running, run `npm run setup`, and look at the app's terminal.";
    return fail(`Something went wrong on our side. Please try again.${hint}`);
  }
}
