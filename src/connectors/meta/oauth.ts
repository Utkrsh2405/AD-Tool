import type { OAuthModule, RefreshResult } from "../types";
import type { Tokens } from "@/server/connections/store";
import { upsertConnection } from "@/server/connections/store";
import { AuthError } from "./client";
import { env, requireEnv } from "@/server/env";

const base = () => `https://graph.facebook.com/${env().META_API_VERSION}`;

interface TokenResp {
  access_token?: string;
  expires_in?: number;
  error?: { message?: string };
}

async function tokenCall(params: Record<string, string>): Promise<{ token: string; expiresAt: Date | null }> {
  const res = await fetch(`${base()}/oauth/access_token?${new URLSearchParams(params)}`);
  const json = (await res.json().catch(() => ({}))) as TokenResp;
  if (!res.ok || !json.access_token) {
    const msg = `Meta token exchange failed: ${json.error?.message ?? res.status}`;
    // 4xx = invalid/expired token or bad credentials: retrying cannot help.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new AuthError(msg);
    throw new Error(msg);
  }
  return { token: json.access_token, expiresAt: json.expires_in ? new Date(Date.now() + json.expires_in * 1000) : null };
}

const exchangeLongLived = (shortToken: string) => {
  const { META_APP_ID, META_APP_SECRET } = requireEnv("META_APP_ID", "META_APP_SECRET");
  return tokenCall({
    grant_type: "fb_exchange_token",
    client_id: META_APP_ID,
    client_secret: META_APP_SECRET,
    fb_exchange_token: shortToken,
  });
};

/** Meta has no refresh token: re-exchange the current long-lived token for a fresh ~60-day one. */
export async function refreshAccessToken(tokens: Tokens): Promise<RefreshResult> {
  if (tokens.expiresAt && tokens.expiresAt.getTime() <= Date.now())
    throw new AuthError("Meta access token has expired; the user must reconnect Meta.");
  const r = await exchangeLongLived(tokens.accessToken);
  return { accessToken: r.token, refreshToken: null, expiresAt: r.expiresAt };
}

async function graph<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${base()}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Meta API error: ${json.error?.message ?? res.status}`);
  return json;
}

export const oauth: OAuthModule = {
  buildAuthUrl({ state, redirectUri }) {
    const { META_APP_ID } = requireEnv("META_APP_ID");
    const q = new URLSearchParams({
      client_id: META_APP_ID,
      redirect_uri: redirectUri,
      state,
      scope: env().META_SCOPES,
      response_type: "code",
    });
    return `https://www.facebook.com/${env().META_API_VERSION}/dialog/oauth?${q}`;
  },

  async handleCallback({ params, redirectUri, orgId, userId }) {
    const code = params.get("code");
    if (!code) throw new Error("Meta did not return an authorization code");
    const { META_APP_ID, META_APP_SECRET } = requireEnv("META_APP_ID", "META_APP_SECRET");
    const short = await tokenCall({
      client_id: META_APP_ID,
      client_secret: META_APP_SECRET,
      redirect_uri: redirectUri,
      code,
    });
    const long = await exchangeLongLived(short.token);

    const me = await graph<{ id: string; name?: string }>("/me?fields=id,name", long.token);
    const perms = await graph<{ data?: { permission: string; status: string }[] }>("/me/permissions", long.token).catch(
      () => ({ data: [] }),
    );
    const scopes = (perms.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission);

    const conn = await upsertConnection({
      orgId,
      platform: "META",
      externalId: me.id,
      displayName: `Meta · ${me.name ?? me.id}`,
      accessToken: long.token,
      refreshToken: null,
      expiresAt: long.expiresAt,
      scopes,
      connectedById: userId,
    });
    return { connectionId: conn.id };
  },
};
