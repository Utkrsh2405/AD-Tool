"use server";

import type { ActionResult, RedirectUris, SaveGoogleInput, TestResult } from "@/lib/auth-setup/contract";
import { logAudit } from "@/server/audit";
import { getSetting, resolveGoogleCreds, setSetting } from "@/server/settings/store";
import { redirectUris } from "@/server/url";
import { fail, withAdmin } from "./lib";

const ID_RE = /^[0-9]{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/i;

export async function saveGoogleCredentials(input: SaveGoogleInput): Promise<ActionResult<{ redirectUris: RedirectUris }>> {
  return withAdmin(
    async (a) => {
      const clientId = String(input.clientId ?? "").trim();
      let clientSecret = String(input.clientSecret ?? "").trim();
      const fe: Record<string, string> = {};
      if (!ID_RE.test(clientId)) fe.clientId = "This should look like 123456789-abc.apps.googleusercontent.com";
      if (!clientSecret) clientSecret = (await getSetting("auth.google"))?.clientSecret ?? "";
      if (!clientSecret) fe.clientSecret = "Paste the Client secret from Google.";
      else if (/\s/.test(clientSecret) || clientSecret.length < 10 || clientSecret.length > 200) fe.clientSecret = "That does not look like a Google Client secret.";
      if (Object.keys(fe).length) return fail("Please check the Google details.", { fieldErrors: fe });
      await setSetting("auth.google", { clientId, clientSecret }, a.userId);
      await logAudit({ orgId: a.orgId, userId: a.userId, action: "auth.google.changed", entity: "setting", entityId: "auth.google", after: { clientIdSuffix: clientId.slice(-30) } });
      return { ok: true, data: { redirectUris: await redirectUris() } };
    },
    { key: "google-save", max: 20 },
  );
}

export async function testGoogleCredentials(): Promise<ActionResult<TestResult>> {
  return withAdmin<TestResult>(
    async () => {
      const creds = await resolveGoogleCreds();
      if (!creds) return { ok: true, data: { ok: false, message: "Save your Client ID and secret first." } };
      if (!ID_RE.test(creds.clientId)) return { ok: true, data: { ok: false, message: "The Client ID format looks wrong." } };
      try {
        const d = await fetch("https://accounts.google.com/.well-known/openid-configuration", { signal: AbortSignal.timeout(8000) });
        if (!d.ok) return { ok: true, data: { ok: true, message: "Format looks right. Could not reach Google to double-check right now." } };
        const conf = (await d.json()) as { token_endpoint?: string };
        if (conf.token_endpoint !== "https://oauth2.googleapis.com/token") return { ok: true, data: { ok: true, message: "Format looks right." } };
        // A deliberately invalid code: Google answers invalid_client for wrong credentials and invalid_grant when they are right.
        const body = new URLSearchParams({
          grant_type: "authorization_code",
          code: "adpilot-check",
          redirect_uri: (await redirectUris()).googleSignIn,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
        });
        const r = await fetch(conf.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(8000) });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (j.error === "invalid_client") return { ok: true, data: { ok: false, message: "Google did not accept this Client ID and secret pair. Check you copied both from the same OAuth client." } };
        if (j.error === "invalid_grant" || j.error === "redirect_uri_mismatch") return { ok: true, data: { ok: true, message: "Google accepted your Client ID and secret." } };
        return { ok: true, data: { ok: true, message: "Format looks right. Google gave an unexpected answer, so try signing in to be sure." } };
      } catch {
        return { ok: true, data: { ok: true, message: "Format looks right. Could not reach Google to double-check (are you offline?)." } };
      }
    },
    { key: "google-test", max: 15 },
  );
}
