/** Pure helpers for the Google connect flow (no I/O, unit-tested). */

export const GOOGLE_REDIRECT_PATH = "/api/connect/google/callback";

export function cleanClientId(raw: string): string {
  return raw.trim().replace(/\s+/g, "");
}

export function validateClientId(raw: string): string | null {
  const v = cleanClientId(raw);
  if (!v) return "Paste the Client ID from Google Cloud.";
  if (!v.endsWith(".apps.googleusercontent.com"))
    return "That does not look like a Client ID. It ends with .apps.googleusercontent.com.";
  if (v.length < 40) return "That Client ID looks too short. Copy it again using the copy icon in Google Cloud.";
  return null;
}

export function validateClientSecret(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "Paste the Client secret from Google Cloud.";
  if (/\s/.test(v)) return "The secret has spaces in it. Copy it again without extra text.";
  if (v.endsWith(".apps.googleusercontent.com")) return "That is the Client ID. The secret is the other value (usually starts with GOCSPX-).";
  if (v.length < 12) return "That secret looks too short. Copy it again from Google Cloud.";
  return null;
}

/** Accepts "123-456-7890" or "1234567890"; empty is fine (optional). */
export function normalizeCustomerId(raw: string): { ok: true; value: string } | { ok: false; message: string } {
  const d = raw.replace(/[\s-]/g, "");
  if (!d) return { ok: true, value: "" };
  if (!/^\d{10}$/.test(d)) return { ok: false, message: "A manager account ID is 10 digits, like 123-456-7890." };
  return { ok: true, value: d };
}

export interface FriendlyGoogleError {
  code: string;
  title: string;
  fix: string;
}

const MAP: Array<[RegExp, FriendlyGoogleError]> = [
  [/CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION|ACTION_NOT_PERMITTED/i, { code: "needs_explorer", title: "Google has not approved your project for real ad accounts yet", fix: "Open the Google Ads API page in Google Cloud and apply for Explorer access. It is usually automatic. Then press Check again." }],
  [/AUTHORIZATION_ERROR/i, { code: "authorization_error", title: "Google rejected the access upgrade", fix: "This is a known Google issue. Create a new Google Cloud project, apply for Explorer access there, and make a new Client ID in it." }],
  [/invalid_grant|expired or was revoked/i, { code: "reconnect", title: "Google access expired", fix: "While the app is in Testing mode Google ends access after 7 days. Press Continue with Google to reconnect." }],
  [/redirect_uri_mismatch/i, { code: "redirect_mismatch", title: "The redirect address does not match", fix: "In Google Cloud, open your Client ID and add the redirect address exactly as shown in step 2." }],
  [/access_denied|not allowed|app not verified/i, { code: "not_test_user", title: "Google would not let you in", fix: "Add your Google email under Audience, Test users. Then press Continue with Google and choose Advanced, Go to app." }],
  [/USER_PERMISSION_DENIED/i, { code: "need_manager", title: "This account is reached through a manager account", fix: "Enter your manager (MCC) account ID in step 4, or sign in with a Google user that has access to the ad account." }],
  [/ALREADY_REGISTERED/i, { code: "mc_registered", title: "This Google Cloud project is already linked to another Merchant Center", fix: "Use a separate Google Cloud project for this store." }],
  [/project isn't registered|UNAUTHENTICATED.*merchant|merchant.*UNAUTHENTICATED/i, { code: "mc_register", title: "Merchant Center needs a one-time link", fix: "We can link it for you. It needs a Merchant Center admin, then about 5 minutes." }],
  [/invalid_client|unauthorized_client/i, { code: "bad_client", title: "Google does not recognise this Client ID or secret", fix: "Go back to step 3 and paste them again. Make sure the type is Web application." }],
  [/has not been used in project|SERVICE_DISABLED|accessNotConfigured/i, { code: "api_disabled", title: "A Google API is not switched on", fix: "Open step 1 and enable Google Ads API and Merchant API, wait a minute, then Check again." }],
];

/** Maps any raw message to a friendly one. Never returns the raw text as the title. */
export function friendlyGoogleError(raw: unknown): FriendlyGoogleError {
  const s = raw instanceof Error ? raw.message : String(raw ?? "");
  for (const [re, f] of MAP) if (re.test(s)) return f;
  return { code: "unknown", title: "Google did not accept that", fix: "Try again in a minute. If it keeps happening, open technical details and share them with support." };
}

/** Strip anything secret-looking before showing technical details. */
export function sanitizeDetail(raw: unknown): string {
  const s = raw instanceof Error ? raw.message : String(raw ?? "");
  return s
    .replace(/ya29\.[\w-]+/g, "[token]")
    .replace(/GOCSPX-[\w-]+/g, "[secret]")
    .replace(/Bearer\s+[\w.-]+/gi, "Bearer [token]")
    .replace(/1\/\/[\w-]{20,}/g, "[token]")
    .slice(0, 300);
}
