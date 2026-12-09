import { env } from "@/server/env";
import { mapMetaError } from "@/server/connect/meta-helpers";

export interface MetaCheck {
  ok: boolean;
  message?: string;
  warning?: string;
  userId?: string;
  name?: string;
  expiresAt?: Date | null;
  scopes: string[];
}

/** Validates a pasted System User / long-lived token. The token is sent only as a bearer header. */
export async function validateMetaToken(token: string): Promise<MetaCheck> {
  const base = `https://graph.facebook.com/${env().META_API_VERSION}`;
  const headers = { Authorization: `Bearer ${token}` };
  const bad: MetaCheck = { ok: false, scopes: [] };
  let me: Response;
  try {
    me = await fetch(`${base}/me?fields=id,name`, { headers, signal: AbortSignal.timeout(12_000) });
  } catch {
    return { ...bad, message: "We could not reach Meta. Check your internet connection and try again." };
  }
  if (!me.ok) return { ...bad, message: "Meta rejected this token. Generate a fresh System User token (never expires) and paste it in full." };
  const who = (await me.json().catch(() => ({}))) as { id?: string; name?: string };
  if (!who.id) return { ...bad, message: "Meta did not recognise this token. Please generate it again." };

  let scopes: string[] = [];
  try {
    const p = await fetch(`${base}/me/permissions`, { headers, signal: AbortSignal.timeout(12_000) });
    if (p.ok) {
      const pj = (await p.json()) as { data?: { permission: string; status: string }[] };
      scopes = (pj.data ?? []).filter((x) => x.status === "granted").map((x) => x.permission);
    }
  } catch { /* permissions endpoint is best effort */ }
  // System user tokens may return an empty list; only block when we got a list without ads_read.
  if (scopes.length && !scopes.includes("ads_read") && !scopes.includes("ads_management"))
    return { ...bad, scopes, message: "This token cannot read ad data. When generating it, tick ads_read (and ads_management if you want to launch ads)." };
  const warning = scopes.length && !scopes.includes("ads_management")
    ? "Reporting will work, but launching ads needs the ads_management permission too."
    : undefined;

  let expiresAt: Date | null = null;
  const { META_APP_ID, META_APP_SECRET } = env();
  if (META_APP_ID && META_APP_SECRET) {
    try {
      const d = await fetch(
        `${base}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${META_APP_ID}|${META_APP_SECRET}`)}`,
        { signal: AbortSignal.timeout(12_000) },
      );
      const dj = (await d.json()) as { data?: { expires_at?: number } };
      if (dj.data?.expires_at) expiresAt = new Date(dj.data.expires_at * 1000);
    } catch { /* optional */ }
  }
  return { ok: true, userId: who.id, name: who.name, expiresAt, scopes, warning };
}

export interface MetaAccountInfo {
  id: string;
  name: string;
  currency: string;
  status: number | undefined;
}

export interface MetaInspection {
  ok: boolean;
  message?: string;
  technical?: string;
  userName?: string;
  userId?: string;
  granted: string[];
  accounts: MetaAccountInfo[];
  expiresAt: Date | null;
}

/** Live checks for the guided flow: /me, /me/permissions, ad accounts (falls back to assigned accounts for System Users). */
export async function inspectMetaToken(token: string): Promise<MetaInspection> {
  const base = `https://graph.facebook.com/${env().META_API_VERSION}`;
  const headers = { Authorization: `Bearer ${token}` };
  const get = async (path: string) => {
    const r = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(12_000) });
    const j = (await r.json().catch(() => ({}))) as { error?: { code?: number; message?: string }; [k: string]: unknown };
    return { ok: r.ok && !j.error, status: r.status, code: j.error?.code, raw: j.error?.message ?? "", json: j };
  };
  const empty: MetaInspection = { ok: false, granted: [], accounts: [], expiresAt: null };
  try {
    const me = await get("/me?fields=id,name");
    if (!me.ok || !me.json.id) {
      const f = mapMetaError(me.code, me.status, me.raw);
      return { ...empty, message: f.message, technical: f.technical };
    }
    const perms = await get("/me/permissions").catch(() => null);
    const granted = perms?.ok
      ? ((perms.json.data as { permission: string; status: string }[] | undefined) ?? []).filter((x) => x.status === "granted").map((x) => x.permission)
      : [];
    const fields = "id,name,currency,account_status";
    let acc = await get(`/me/adaccounts?fields=${fields}&limit=100`).catch(() => null);
    let rows = (acc?.ok ? (acc.json.data as Record<string, unknown>[]) : []) ?? [];
    if (!rows.length) {
      acc = await get(`/me/assigned_ad_accounts?fields=${fields}&limit=100`).catch(() => null);
      rows = (acc?.ok ? (acc.json.data as Record<string, unknown>[]) : []) ?? [];
    }
    const accounts = rows.map((a) => ({
      id: String(a.id),
      name: String(a.name ?? a.id),
      currency: String(a.currency ?? "INR"),
      status: typeof a.account_status === "number" ? a.account_status : undefined,
    }));
    let expiresAt: Date | null = null;
    const { META_APP_ID, META_APP_SECRET } = env();
    if (META_APP_ID && META_APP_SECRET) {
      try {
        const d = await get(`/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${META_APP_ID}|${META_APP_SECRET}`)}`);
        const exp = (d.json.data as { expires_at?: number } | undefined)?.expires_at;
        if (exp) expiresAt = new Date(exp * 1000);
      } catch { /* optional */ }
    }
    return { ok: true, userId: String(me.json.id), userName: me.json.name ? String(me.json.name) : undefined, granted, accounts, expiresAt };
  } catch {
    return { ...empty, message: "We could not reach Meta. Check your internet connection and try again." };
  }
}
