import type { OAuthModule, RefreshResult } from "../types";
import type { Tokens } from "@/server/connections/store";
import { upsertConnection } from "@/server/connections/store";
import { env, requireEnv } from "@/server/env";

/** Auth failure (401 / revoked grant). Workers flip the connection to NEEDS_REAUTH and stop retrying. */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  return (await res.json().catch(() => ({}))) as TokenResponse;
}

export const oauth: OAuthModule = {
  buildAuthUrl({ state, redirectUri }) {
    const { GOOGLE_CLIENT_ID } = requireEnv("GOOGLE_CLIENT_ID");
    const u = new URL(AUTH_URL);
    u.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: env().GOOGLE_SCOPES.split(/[,\s]+/).filter(Boolean).join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    }).toString();
    return u.toString();
  },

  async handleCallback({ params, redirectUri, orgId, userId }) {
    const err = params.get("error");
    if (err) throw new Error(err === "access_denied" ? "Google access was declined. Please try again." : `Google error: ${err}`);
    const code = params.get("code");
    if (!code) throw new Error("Google did not return an authorization code. Please try connecting again.");

    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = requireEnv("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
    const tok = await tokenRequest({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    if (!tok.access_token) throw new Error(`Google token exchange failed: ${tok.error_description ?? tok.error ?? "unknown error"}`);
    if (!tok.refresh_token)
      throw new Error(
        "Google did not grant offline access. Please retry the connection and approve all permissions (if it persists, remove AdPilot at myaccount.google.com/permissions first).",
      );

    const ui = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${tok.access_token}` } });
    if (!ui.ok) throw new Error("Could not read your Google profile. Please retry.");
    const info = (await ui.json()) as { sub?: string; email?: string };
    if (!info.sub) throw new Error("Google profile response was missing the account id.");

    const conn = await upsertConnection({
      orgId,
      platform: "GOOGLE",
      externalId: info.sub,
      displayName: info.email ?? info.sub,
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token,
      expiresAt: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null,
      scopes: tok.scope ? tok.scope.split(" ") : [],
      connectedById: userId,
    });
    return { connectionId: conn.id };
  },
};

export async function refreshAccessToken(tokens: Tokens): Promise<RefreshResult> {
  if (!tokens.refreshToken) throw new AuthError("No Google refresh token stored. Please reconnect Google.");
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = requireEnv("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  const tok = await tokenRequest({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: tokens.refreshToken,
    grant_type: "refresh_token",
  });
  if (tok.error === "invalid_grant")
    throw new AuthError("Google access expired or was revoked (invalid_grant). Please reconnect Google.");
  if (!tok.access_token) throw new Error(`Google token refresh failed: ${tok.error_description ?? tok.error ?? "unknown error"}`);
  return {
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token ?? null,
    expiresAt: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null,
  };
}
