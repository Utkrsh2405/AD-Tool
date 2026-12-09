import { env } from "@/server/env";
import { getValidAccessToken, markConnection } from "@/server/connections/store";
import { pauseFor, waitIfPaused, RateLimitError } from "@/lib/rate-limit";

export class ShopifyAuthError extends Error {}
export class ShopifyGraphqlError extends Error {
  constructor(message: string, public readonly errors: unknown[]) {
    super(message);
  }
}

interface GqlResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string } }[];
  extensions?: {
    cost?: {
      requestedQueryCost?: number;
      throttleStatus?: { maximumAvailable: number; currentlyAvailable: number; restoreRate: number };
    };
  };
}

const LOW_WATER = 200; // pause when fewer cost points than this remain

/** Cost-aware GraphQL call. Tokens only ever travel in the X-Shopify-Access-Token header. */
export async function shopifyGraphql<T>(
  connectionId: string,
  shop: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const key = `shopify:${shop}`;
  await waitIfPaused(key);
  const token = await getValidAccessToken(connectionId);
  const res = await fetch(`https://${shop}/admin/api/${env().SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 429) {
    const ms = (Number(res.headers.get("retry-after")) || 2) * 1000;
    await pauseFor(key, ms);
    throw new RateLimitError(ms, "Shopify HTTP 429");
  }
  if (res.status === 401 || res.status === 403) {
    const msg = `Shopify returned HTTP ${res.status}`;
    await markConnection(connectionId, "NEEDS_REAUTH", msg);
    throw new ShopifyAuthError(msg);
  }
  if (!res.ok) throw new Error(`Shopify HTTP ${res.status}`);

  const body = (await res.json()) as GqlResponse<T>;
  const ts = body.extensions?.cost?.throttleStatus;
  if (body.errors?.length) {
    if (body.errors.some((e) => e.extensions?.code === "THROTTLED")) {
      const need = body.extensions?.cost?.requestedQueryCost ?? LOW_WATER;
      const rate = ts?.restoreRate ?? 50;
      const ms = Math.max(2000, Math.ceil(((need - (ts?.currentlyAvailable ?? 0)) / rate) * 1000));
      await pauseFor(key, ms);
      throw new RateLimitError(ms, "Shopify GraphQL THROTTLED");
    }
    throw new ShopifyGraphqlError(body.errors.map((e) => e.message).join("; "), body.errors);
  }
  if (ts && ts.currentlyAvailable < LOW_WATER) {
    await pauseFor(key, Math.ceil(((LOW_WATER - ts.currentlyAvailable) / ts.restoreRate) * 1000));
  }
  return body.data as T;
}

export interface Page<N> {
  nodes: N[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

/** Walks a cursor connection. The query must declare `$after: String`. */
export async function* paginate<D, N>(
  connectionId: string,
  shop: string,
  query: string,
  variables: Record<string, unknown>,
  pick: (data: D) => Page<N>,
): AsyncGenerator<N> {
  let after: string | null = null;
  for (;;) {
    const data: D = await shopifyGraphql<D>(connectionId, shop, query, { ...variables, after });
    const page = pick(data);
    for (const n of page.nodes) yield n;
    if (!page.pageInfo.hasNextPage) return;
    after = page.pageInfo.endCursor;
  }
}

// ───────────────────────── Bulk operations ─────────────────────────
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface BulkOp {
  id: string;
  status: string;
  errorCode?: string | null;
  url?: string | null;
}

/** Runs a bulk query and resolves with the JSONL result URL (null when the result set is empty). */
export async function runBulkQuery(
  connectionId: string,
  shop: string,
  innerQuery: string,
  opts: { pollMs?: number; timeoutMs?: number } = {},
): Promise<string | null> {
  const start = await shopifyGraphql<{
    bulkOperationRunQuery: { bulkOperation: { id: string } | null; userErrors: { message: string }[] };
  }>(
    connectionId,
    shop,
    `mutation($q: String!) { bulkOperationRunQuery(query: $q) { bulkOperation { id status } userErrors { message } } }`,
    { q: innerQuery },
  );
  const { bulkOperation, userErrors } = start.bulkOperationRunQuery;
  let opId = bulkOperation?.id;
  if (!opId && userErrors.some((e) => /already|in progress/i.test(e.message))) {
    // A previous attempt (e.g. interrupted by a rate limit) left an operation running: resume it.
    const cur = await shopifyGraphql<{ currentBulkOperation: { id: string; status: string } | null }>(
      connectionId,
      shop,
      `query { currentBulkOperation(type: QUERY) { id status } }`,
    );
    const c = cur.currentBulkOperation;
    if (c && (c.status === "CREATED" || c.status === "RUNNING")) opId = c.id;
  }
  if (!opId) {
    throw new ShopifyGraphqlError(userErrors.map((e) => e.message).join("; ") || "Bulk start failed", userErrors);
  }
  const deadline = Date.now() + (opts.timeoutMs ?? 90 * 60_000);
  while (Date.now() < deadline) {
    await sleep(opts.pollMs ?? 5000);
    const r = await shopifyGraphql<{ node: BulkOp | null }>(
      connectionId,
      shop,
      `query($id: ID!) { node(id: $id) { ... on BulkOperation { id status errorCode url } } }`,
      { id: opId },
    );
    const s = r.node?.status;
    if (s === "COMPLETED") return r.node?.url ?? null;
    if (s === "FAILED" || s === "CANCELED" || s === "EXPIRED") {
      throw new Error(`Shopify bulk operation ${s}${r.node?.errorCode ? ` (${r.node.errorCode})` : ""}`);
    }
  }
  throw new Error("Shopify bulk operation timed out");
}

/** Streams a bulk-result JSONL file line by line (the URL is pre-signed; no auth header). */
export async function* streamJsonl<T = Record<string, unknown>>(url: string): AsyncGenerator<T> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Bulk download failed: HTTP ${res.status}`);
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line) as T;
    }
  }
  if (buf.trim()) yield JSON.parse(buf) as T;
}
