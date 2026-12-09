import { getValidAccessToken } from "@/server/connections/store";
import { env } from "@/server/env";
import { pauseFor, RateLimitError, waitIfPaused } from "@/lib/rate-limit";
import { AuthError } from "./oauth";

export { AuthError };

// Override with GOOGLE_ADS_API_VERSION when Google sunsets a version.
export const GOOGLE_ADS_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v26";
export const ADS_BASE = `https://googleads.googleapis.com/${GOOGLE_ADS_VERSION}`;
/** One pause lane: the developer token's quota is shared across all customers. */
export const RATE_KEY = "google:ads";

export class GoogleApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GoogleApiError";
  }
}

export type GoogleRow = Record<string, unknown>;

/** Read a dotted camelCase path (e.g. "campaign.id") from a REST row. */
export function pick(row: GoogleRow, path: string): unknown {
  let cur: unknown = row;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}
export const str = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v));
export const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const microsToCurrency = (micros: unknown) => num(micros) / 1e6;

/** Customer ids appear with dashes in the UI; the API wants digits only. */
export const digits = (s: string) => s.replace(/\D/g, "");

interface ErrBody {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: Array<{ retryDelay?: string; errors?: Array<{ errorCode?: Record<string, string> }> }>;
  };
}

/** "30s" / "1.5s" -> ms */
const parseDelay = (s?: string) => (s ? Math.ceil(parseFloat(s) * 1000) : undefined);

async function raise(status: number, body: ErrBody): Promise<never> {
  const e = body.error;
  const codes = (e?.details ?? []).flatMap((d) => (d.errors ?? []).flatMap((x) => Object.values(x.errorCode ?? {})));
  const msg = e?.message ?? `Google Ads API error ${status}`;
  const throttled =
    status === 429 ||
    e?.status === "RESOURCE_EXHAUSTED" ||
    codes.some((c) => /RESOURCE_EXHAUSTED|RATE_EXCEEDED|RESOURCE_TEMPORARILY_EXHAUSTED/.test(c));
  if (throttled) {
    const ms = (e?.details ?? []).map((d) => parseDelay(d.retryDelay)).find(Boolean) ?? 60_000;
    await pauseFor(RATE_KEY, ms);
    throw new RateLimitError(ms, "Google Ads rate limit");
  }
  if (status === 401 || e?.status === "UNAUTHENTICATED" || codes.includes("AUTHENTICATION_ERROR") || codes.includes("OAUTH_TOKEN_INVALID"))
    throw new AuthError(msg);
  throw new GoogleApiError(status, `${msg}${codes.length ? ` [${codes.join(",")}]` : ""}`);
}

async function headers(connectionId: string, loginCustomerId?: string, useDefaultLogin = true): Promise<Record<string, string>> {
  const e = env();
  const token = await getValidAccessToken(connectionId);
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  // Developer tokens were retired by Google on 2026-09-09; only send one if an old setup still has it.
  if (e.GOOGLE_ADS_DEVELOPER_TOKEN) h["developer-token"] = e.GOOGLE_ADS_DEVELOPER_TOKEN;
  const login = loginCustomerId ?? (useDefaultLogin ? e.GOOGLE_ADS_LOGIN_CUSTOMER_ID : undefined);
  if (login) h["login-customer-id"] = digits(login);
  return h;
}

async function call(url: string, init: RequestInit): Promise<unknown> {
  await waitIfPaused(RATE_KEY);
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok) return raise(res.status, (Array.isArray(body) ? body[0] : body) as ErrBody);
  return body;
}

export async function googleAdsGet(connectionId: string, path: string, loginCustomerId?: string): Promise<unknown> {
  return call(`${ADS_BASE}/${path}`, { method: "GET", headers: await headers(connectionId, loginCustomerId, !path.startsWith("customers:")) });
}

/** Runs a GAQL query via searchStream and flattens all batches into rows. */
export async function googleAdsSearch(
  connectionId: string,
  customerId: string,
  gaql: string,
  opts: { loginCustomerId?: string } = {},
): Promise<GoogleRow[]> {
  const body = await call(`${ADS_BASE}/customers/${digits(customerId)}/googleAds:searchStream`, {
    method: "POST",
    headers: await headers(connectionId, opts.loginCustomerId),
    body: JSON.stringify({ query: gaql }),
  });
  const batches = Array.isArray(body) ? (body as Array<{ results?: GoogleRow[] }>) : [];
  return batches.flatMap((b) => b.results ?? []);
}

/** Phase 5 stub: POST customers/{id}/{service}:mutate with a typed operations payload. */
export async function googleAdsMutate(
  connectionId: string,
  customerId: string,
  service: string,
  operations: unknown[],
  opts: { loginCustomerId?: string } = {},
): Promise<unknown> {
  return call(`${ADS_BASE}/customers/${digits(customerId)}/${service}:mutate`, {
    method: "POST",
    headers: await headers(connectionId, opts.loginCustomerId),
    body: JSON.stringify({ operations }),
  });
}

/**
 * GoogleAdsService.Mutate: one atomic request holding many typed MutateOperations
 * (temporary negative ids in resource names link new objects together).
 * Returns the response array in the same order as the operations.
 */
export async function googleAdsMutateBatch(
  connectionId: string,
  customerId: string,
  mutateOperations: unknown[],
  opts: { loginCustomerId?: string } = {},
): Promise<GoogleRow[]> {
  const body = (await call(`${ADS_BASE}/customers/${digits(customerId)}/googleAds:mutate`, {
    method: "POST",
    headers: await headers(connectionId, opts.loginCustomerId),
    body: JSON.stringify({ mutateOperations, partialFailure: false }),
  })) as { mutateOperationResponses?: GoogleRow[] };
  return body.mutateOperationResponses ?? [];
}

/** Generic POST to any Google Ads REST path under the versioned base (e.g. "customers/1:generateKeywordIdeas"). */
export async function googleAdsPost(
  connectionId: string,
  path: string,
  body: unknown,
  opts: { loginCustomerId?: string; useDefaultLogin?: boolean } = {},
): Promise<unknown> {
  return call(`${ADS_BASE}/${path}`, {
    method: "POST",
    headers: await headers(connectionId, opts.loginCustomerId, opts.useDefaultLogin ?? true),
    body: JSON.stringify(body),
  });
}

/**
 * GoogleAdsService.Mutate with validateOnly=true: Google checks everything and creates nothing.
 * Returns ok, or the list of problems Google found.
 */
export async function googleAdsValidateBatch(
  connectionId: string,
  customerId: string,
  mutateOperations: unknown[],
  opts: { loginCustomerId?: string } = {},
): Promise<{ ok: boolean; errors: { path?: string; message: string }[] }> {
  try {
    await call(`${ADS_BASE}/customers/${digits(customerId)}/googleAds:mutate`, {
      method: "POST",
      headers: await headers(connectionId, opts.loginCustomerId),
      body: JSON.stringify({ mutateOperations, partialFailure: false, validateOnly: true }),
    });
    return { ok: true, errors: [] };
  } catch (e) {
    if (e instanceof GoogleApiError) return { ok: false, errors: [{ message: e.message.slice(0, 600) }] };
    throw e;
  }
}
