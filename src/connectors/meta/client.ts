import { createHmac } from "node:crypto";
import { env } from "@/server/env";
import { getValidAccessToken } from "@/server/connections/store";
import { pauseFor, waitIfPaused, RateLimitError } from "@/lib/rate-limit";

/** Token invalid/expired/revoked: processors mark the connection NEEDS_REAUTH. */
export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

export class MetaApiError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
    public readonly status?: number,
    public readonly subcode?: number,
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

type Params = Record<string, string | number | boolean | undefined>;
interface MetaErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string };
}
interface Usage {
  call_count?: number;
  total_time?: number;
  total_cputime?: number;
  estimated_time_to_regain_access?: number;
}

const RATE_CODES = new Set([4, 17, 32, 613]);
const isRateCode = (c?: number) => c !== undefined && (RATE_CODES.has(c) || (c >= 80000 && c <= 80014));
const DEFAULT_PAUSE_MS = 5 * 60_000;

export const pauseKey = (connectionId: string) => `meta:${connectionId}`;

/** Pause proactively when usage headers show we are near the cap (>= 90%). */
async function handleUsageHeaders(res: Response, key: string) {
  let waitMin = 0;
  const check = (u: Usage) => {
    if (Math.max(u.call_count ?? 0, u.total_time ?? 0, u.total_cputime ?? 0) >= 90)
      waitMin = Math.max(waitMin, u.estimated_time_to_regain_access || 1);
  };
  try {
    const buc = res.headers.get("x-business-use-case-usage");
    if (buc) for (const arr of Object.values(JSON.parse(buc) as Record<string, Usage[]>)) arr.forEach(check);
    const app = res.headers.get("x-app-usage");
    if (app) check(JSON.parse(app) as Usage);
  } catch {
    /* malformed header: ignore */
  }
  if (waitMin > 0) await pauseFor(key, waitMin * 60_000);
}

async function request<T>(method: "GET" | "POST", connectionId: string, pathOrUrl: string, params: Params): Promise<T> {
  const key = pauseKey(connectionId);
  await waitIfPaused(key);
  const token = await getValidAccessToken(connectionId);
  // appsecret_proof is optional: System User tokens work without an app secret unless the app enforces it.
  const secret = env().META_APP_SECRET;
  const proof = secret ? createHmac("sha256", secret).update(token).digest("hex") : undefined;

  const isUrl = pathOrUrl.startsWith("https://");
  const url = new URL(isUrl ? pathOrUrl : `https://graph.facebook.com/${env().META_API_VERSION}${pathOrUrl}`);
  const body = new URLSearchParams();
  const target = method === "GET" ? url.searchParams : body;
  for (const [k, v] of Object.entries(params)) if (v !== undefined) target.set(k, String(v));
  if (proof) target.set("appsecret_proof", proof);

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: method === "POST" ? body : undefined,
  });
  await handleUsageHeaders(res, key);

  const json = (await res.json().catch(() => ({}))) as T & MetaErrorBody;
  if (res.ok && !json.error) return json;

  const code = json.error?.code;
  const msg = json.error?.message ?? `HTTP ${res.status}`;
  if (code === 190 || res.status === 401) throw new AuthError(msg);
  if (res.status === 429 || isRateCode(code)) {
    await pauseFor(key, DEFAULT_PAUSE_MS);
    throw new RateLimitError(DEFAULT_PAUSE_MS, `Meta rate limit (${code ?? res.status}): ${msg}`);
  }
  throw new MetaApiError(`Meta API error${code ? ` ${code}` : ""}: ${msg}`, code, res.status, json.error?.error_subcode);
}

export const metaGet = <T>(connectionId: string, path: string, params: Params = {}) =>
  request<T>("GET", connectionId, path, params);
export const metaPost = <T>(connectionId: string, path: string, params: Params = {}) =>
  request<T>("POST", connectionId, path, params);

interface Page<T> {
  data: T[];
  paging?: { next?: string };
}

/** Follows paging.next cursors (the next URL already carries all params; the proof is re-added). */
export async function* metaPaginate<T>(connectionId: string, path: string, params: Params = {}): AsyncGenerator<T[]> {
  let next: string | undefined = path;
  let first = true;
  while (next) {
    const page: Page<T> = await request<Page<T>>("GET", connectionId, next, first ? { limit: 100, ...params } : {});
    first = false;
    yield page.data ?? [];
    next = page.paging?.next;
  }
}

export async function metaGetAll<T>(connectionId: string, path: string, params: Params = {}): Promise<T[]> {
  const out: T[] = [];
  for await (const rows of metaPaginate<T>(connectionId, path, params)) out.push(...rows);
  return out;
}
