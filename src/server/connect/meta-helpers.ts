/** Pure helpers for the Meta guided flow (no I/O, unit tested). */

export const META_REQUIRED = ["ads_read"] as const;
export const META_WANTED = ["ads_read", "ads_management", "business_management", "catalog_management"] as const;

const PERMISSION_EXPLAIN: Record<string, string> = {
  ads_read: "ads_read lets us read your ad results. Without it nothing can sync.",
  ads_management: "ads_management lets us launch and edit campaigns. Reporting works without it.",
  business_management: "business_management lets us find your pages and catalogs.",
  catalog_management: "catalog_management lets us read your product catalog (optional).",
};

export interface PermissionDiff {
  missing: string[];
  blocking: boolean;
  explanations: string[];
}

/** granted = [] means the platform returned no list (System User tokens may); then we cannot judge. */
export function diffPermissions(granted: string[]): PermissionDiff {
  if (!granted.length) return { missing: [], blocking: false, explanations: [] };
  const have = new Set(granted);
  const missing = META_WANTED.filter((p) => !have.has(p));
  const blocking = !have.has("ads_read") && !have.has("ads_management");
  return { missing, blocking, explanations: missing.map((p) => PERMISSION_EXPLAIN[p] ?? p) };
}

const STATUS: Record<number, string> = {
  1: "Active", 2: "Disabled", 3: "Payment due", 7: "In review", 8: "Payment pending",
  9: "Grace period", 100: "Closing", 101: "Closed",
};
export const accountStatusLabel = (n?: number) => (n === undefined ? "Unknown" : (STATUS[n] ?? "Unknown"));
/** Accounts we can pull data from. Disabled/closed ones are shown greyed out. */
export const isUsableStatus = (n?: number) => n === 1 || n === 3 || n === 8 || n === 9;

export interface FriendlyError {
  message: string;
  technical: string;
}

/** Maps Meta error codes to plain-English fixes. Technical text is sanitised (no tokens). */
export function mapMetaError(code: number | undefined, status: number | undefined, raw = ""): FriendlyError {
  const technical = sanitize(`${code ?? status ?? "error"}: ${raw}`.slice(0, 300));
  if (code === 190 || status === 401)
    return { message: "Meta says this token is invalid or expired. Generate a new one in Business Settings and paste it in full.", technical };
  if (code === 200 || code === 10 || code === 3)
    return { message: "The token is missing permissions. Generate it again and tick ads_read and ads_management.", technical };
  if (code === 100)
    return { message: "Meta could not use this token. Make sure it was generated for your app and pasted completely.", technical };
  if (code === 4 || code === 17 || code === 32 || code === 613 || status === 429)
    return { message: "Meta is asking us to slow down. Wait a minute and press Check again.", technical };
  if (status !== undefined && status >= 500)
    return { message: "Meta is having a problem right now. Try again in a few minutes.", technical };
  return { message: "Meta did not accept this token. Generate a fresh one and try again.", technical };
}

export function sanitize(s: string): string {
  return s
    .replace(/EAA[A-Za-z0-9]{8,}/g, "[token]")
    .replace(/access_token=[^&\s]+/gi, "access_token=[hidden]")
    .replace(/Bearer\s+\S+/gi, "Bearer [hidden]");
}

export function looksLikeMetaToken(t: string): boolean {
  const s = t.trim();
  return s.length >= 40 && !/\s/.test(s);
}

export const META_APP_ID_RE = /^\d{8,20}$/;
export const META_APP_SECRET_RE = /^[a-f0-9]{32}$/i;

export function redirectUriFor(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, "")}/api/connect/meta/callback`;
}
