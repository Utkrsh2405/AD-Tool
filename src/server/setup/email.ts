"use server";

import type { ActionResult, SaveEmailInput, TestResult } from "@/lib/auth-setup/contract";
import { logAudit } from "@/server/audit";
import { sendEmail } from "@/server/notify";
import { deleteSetting, getSetting, resolveEmailProvider, setSetting } from "@/server/settings/store";
import { EMAIL_RE, fail, withAdmin } from "./lib";

const FROM_RE = /^(?:[^<>@\r\n]{1,60}\s)?<?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}>?$/;

export async function saveEmailProvider(input: SaveEmailInput): Promise<ActionResult> {
  return withAdmin(
    async (a) => {
      if (input.provider === "NONE") {
        await setSetting("email.provider", { provider: "NONE", apiKey: "", from: "" }, a.userId);
        await deleteSetting("email.verifiedAt");
        await logAudit({ orgId: a.orgId, userId: a.userId, action: "email.provider.changed", entity: "setting", entityId: "email.provider", after: { provider: "NONE" } });
        return { ok: true, data: undefined };
      }
      let apiKey = String(input.apiKey ?? "").trim();
      const from = String(input.from ?? "").trim();
      const fe: Record<string, string> = {};
      if (!apiKey) apiKey = (await getSetting("email.provider"))?.apiKey ?? "";
      if (!apiKey) fe.apiKey = "Paste your Resend API key.";
      else if (!/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey)) fe.apiKey = "A Resend key starts with re_";
      if (from && !FROM_RE.test(from)) fe.from = "Use an address like AdPilot <hello@yourbrand.com>";
      if (Object.keys(fe).length) return fail("Please check the email details.", { fieldErrors: fe });
      await setSetting("email.provider", { provider: "RESEND", apiKey, from: from || "AdPilot <onboarding@resend.dev>" }, a.userId);
      await deleteSetting("email.verifiedAt"); // provider changed: it must be tested again
      await logAudit({ orgId: a.orgId, userId: a.userId, action: "email.provider.changed", entity: "setting", entityId: "email.provider", after: { provider: "RESEND", from: from || "default" } });
      return { ok: true, data: undefined };
    },
    { key: "email-save", max: 20 },
  );
}

export async function sendTestEmail(to?: string): Promise<ActionResult<TestResult>> {
  return withAdmin<TestResult>(
    async (a) => {
      const target = (to?.trim() || a.email).toLowerCase();
      if (!EMAIL_RE.test(target)) return fail("Enter a valid email address.");
      if (!(await resolveEmailProvider())) return { ok: true, data: { ok: false, message: "Save your Resend details first." } };
      const r = await sendEmail({ to: [target], subject: "AdPilot test email", html: "<p>It works. AdPilot can now email your sign-in codes.</p>" });
      await logAudit({ orgId: a.orgId, userId: a.userId, action: "email.test.sent", entity: "setting", entityId: "email.provider", after: { ok: r.ok } });
      if (r.ok) await setSetting("email.verifiedAt", { at: new Date().toISOString() }, a.userId);
      if (r.ok) return { ok: true, data: { ok: true, message: `Sent to ${target}. Check your inbox (and spam).` } };
      return { ok: true, data: { ok: false, message: `${r.error ?? "Could not send."}. If you use the free test sender, Resend only delivers to the email you signed up to Resend with.` } };
    },
    { key: "email-test", max: 5 },
  );
}
