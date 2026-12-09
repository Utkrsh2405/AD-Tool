import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { isBlockedHostname, isBlockedIp } from "./net-guard";
import { resolveEmailProvider } from "./settings/store";

/** Resend REST email. Never throws; returns ok:false when not configured or on failure. */
export async function sendEmail(o: {
  to: string[];
  subject: string;
  html: string;
  attachments?: { filename: string; content: Buffer }[];
}): Promise<{ ok: boolean; error?: string }> {
  // Env vars win over the provider saved by the setup wizard (see settings/store.ts).
  const provider = await resolveEmailProvider().catch(() => null);
  if (!provider) {
    console.warn("[notify] no email provider configured; email not sent");
    return { ok: false, error: "Email is not set up yet" };
  }
  const key = provider.apiKey;
  if (o.to.length === 0) return { ok: false, error: "No recipients" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: provider.from,
        to: o.to,
        subject: o.subject,
        html: o.html,
        attachments: o.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      console.warn(`[notify] email failed with status ${res.status}`);
      return { ok: false, error: `Email provider returned ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.warn(`[notify] email error: ${(e as Error).name}`);
    return { ok: false, error: "Could not reach the email provider" };
  }
}

export interface LoginEmailResult {
  ok: boolean;
  /** Friendly, safe-to-show reason when ok is false. */
  reason?: string;
  /** Only ever set when NODE_ENV === "development" and sending failed or no provider is configured, so the UI can show the code. */
  devCode?: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Emails a 6-digit code. Never throws. Never logs the code. */
export async function sendLoginEmail(to: string, code: string, purpose: "LOGIN" | "RESET" | "SETUP_VERIFY"): Promise<LoginEmailResult> {
  const what = purpose === "RESET" ? "reset your password" : purpose === "SETUP_VERIFY" ? "verify your email" : "sign in";
  const subject = `Your AdPilot code: ${code}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:420px"><p>Use this code to ${what} on AdPilot India:</p><p style="font-size:30px;letter-spacing:6px;font-weight:600">${esc(code)}</p><p style="color:#666;font-size:13px">It works for 10 minutes. If you did not ask for it, you can ignore this email.</p></div>`;
  try {
    const r = await sendEmail({ to: [to], subject, html });
    if (r.ok) return { ok: true };
    // Development: any send failure (no provider, bad key, ...) falls back to the on-screen code so nobody is locked out.
    if (process.env.NODE_ENV === "development") return { ok: true, devCode: code };
    return { ok: false, reason: r.error ?? "We could not send the email. Please try again." };
  } catch {
    if (process.env.NODE_ENV === "development") return { ok: true, devCode: code };
    return { ok: false, reason: "We could not send the email. Please try again." };
  }
}

/** POST JSON to a user-supplied https URL with SSRF protection. Never throws. */
export async function postWebhook(
  url: string,
  payload: unknown,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, error: "Invalid URL" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "Only https URLs are allowed" };
  if (u.username || u.password) return { ok: false, error: "URLs with credentials are not allowed" };
  if (isBlockedHostname(u.hostname)) return { ok: false, error: "That address is not allowed" };
  try {
    const addrs = await lookup(u.hostname, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isBlockedIp(a.address)))
      return { ok: false, error: "That address is not allowed" };
    // Connect to the vetted IP itself (no second DNS lookup); Host header and TLS servername stay the hostname.
    const pinned = addrs[0]!;
    const body = JSON.stringify(payload);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          hostname: u.hostname.replace(/^\[|\]$/g, ""),
          port: u.port || 443,
          path: `${u.pathname}${u.search}`,
          method: "POST",
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
          servername: isIP(u.hostname) ? undefined : u.hostname,
          lookup: (_h, _o, cb) => cb(null, pinned.address, pinned.family),
          timeout: 10_000,
        },
        (res) => { res.resume(); resolve(res.statusCode ?? 0); },
      );
      req.on("timeout", () => { req.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" })); });
      req.on("error", reject);
      req.end(body);
    });
    return { ok: status >= 200 && status < 300, status };
  } catch (e) {
    return { ok: false, error: (e as Error).name === "TimeoutError" ? "Timed out" : "Could not reach the webhook" };
  }
}
