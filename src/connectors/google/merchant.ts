import { db } from "@/server/db";
import { getValidAccessToken, markConnection } from "@/server/connections/store";
import { pauseFor, RateLimitError, waitIfPaused } from "@/lib/rate-limit";
import { AuthError } from "./oauth";

export { AuthError };

/** Merchant API v1 (Content API for Shopping sunsets Aug 2026). Scope: https://www.googleapis.com/auth/content */
const BASE = "https://merchantapi.googleapis.com";
const RATE_KEY = "google:merchant";
const SUPPLEMENTAL_NAME = "AdPilot product-set labels";

export class MerchantApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MerchantApiError";
  }
}

export interface GoogleCatalogConfig {
  googleDataSource?: string;
  /** True only after the supplemental source was successfully linked to every primary source. */
  googleLinked?: boolean;
  languageCode?: string;
  feedLabel?: string;
}

interface ErrBody {
  error?: { code?: number; status?: string; message?: string };
}

const REGISTER_HELP =
  "Google needs a one-time developer registration for the Merchant API. In Merchant Center open Settings > API access (or call accounts/{id}/developerRegistration:registerGcp with your developer email), then retry.";

/** One authenticated Merchant API call. 401 -> AuthError (+NEEDS_REAUTH), 429 -> RateLimitError. Tokens are never logged. */
export async function merchantCall<T>(
  connectionId: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  await waitIfPaused(RATE_KEY);
  const token = await getValidAccessToken(connectionId);
  const res = await fetch(`${BASE}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.ok) return ((await res.json().catch(() => ({}))) as T) ?? ({} as T);
  const j = (await res.json().catch(() => ({}))) as ErrBody;
  const msg = j.error?.message ?? `Merchant API error ${res.status}`;
  if (res.status === 429 || j.error?.status === "RESOURCE_EXHAUSTED") {
    const ra = Number(res.headers.get("retry-after"));
    const ms = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000;
    await pauseFor(RATE_KEY, ms);
    throw new RateLimitError(ms, "Google Merchant rate limit");
  }
  if (res.status === 401) {
    await markConnection(connectionId, "NEEDS_REAUTH", msg);
    throw new AuthError(msg);
  }
  if (res.status === 403 && /register|GCP project|developer/i.test(msg)) throw new MerchantApiError(403, `${REGISTER_HELP} (${msg})`);
  throw new MerchantApiError(res.status, msg);
}

export const readConfig = (c: unknown): GoogleCatalogConfig =>
  c && typeof c === "object" ? (c as GoogleCatalogConfig) : {};

/** Merchant API accounts list (used by discover.ts). Returns numeric account ids. */
export async function listMerchantAccounts(connectionId: string): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  let pageToken = "";
  do {
    const r = await merchantCall<{ accounts?: { name?: string; accountId?: string; accountName?: string }[]; nextPageToken?: string }>(
      connectionId,
      "GET",
      `accounts/v1/accounts?pageSize=250${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
    );
    for (const a of r.accounts ?? []) {
      const id = a.accountId ?? a.name?.split("/")[1];
      if (id) out.push({ id: String(id), name: a.accountName ?? `Merchant Center ${id}` });
    }
    pageToken = r.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

interface DataSource {
  name?: string;
  displayName?: string;
  supplementalProductDataSource?: unknown;
  primaryProductDataSource?: { defaultRule?: { takeFromDataSources?: Record<string, unknown>[] } };
}

/** Prepend our supplemental source to each primary source's rules so labels take effect. Best effort. */
async function linkToPrimaries(connectionId: string, accountPath: string, supplemental: string): Promise<void> {
  const list = await merchantCall<{ dataSources?: DataSource[] }>(connectionId, "GET", `datasources/v1/${accountPath}/dataSources?pageSize=100`);
  for (const ds of list.dataSources ?? []) {
    if (!ds.name || !ds.primaryProductDataSource) continue;
    const rules = ds.primaryProductDataSource.defaultRule?.takeFromDataSources ?? [];
    if (rules.some((r) => r.supplementalDataSourceName === supplemental)) continue;
    const next = [{ supplementalDataSourceName: supplemental }, ...(rules.length ? rules : [{ self: true }])]; // patch replaces whole rule list
    await merchantCall(connectionId, "PATCH", `datasources/v1/${ds.name}?updateMask=primaryProductDataSource.defaultRule.takeFromDataSources`, {
      primaryProductDataSource: { defaultRule: { takeFromDataSources: next } },
    });
  }
}

export async function ensureSupplementalDataSource(catalogId: string): Promise<string> {
  const cat = await db.catalog.findUniqueOrThrow({ where: { id: catalogId } });
  const cfg = readConfig(cat.config);
  if (cfg.googleDataSource && cfg.googleLinked) return cfg.googleDataSource;
  const accountPath = `accounts/${cat.externalId}`;
  const list = await merchantCall<{ dataSources?: DataSource[] }>(cat.connectionId, "GET", `datasources/v1/${accountPath}/dataSources?pageSize=100`);
  let ds: DataSource | undefined = cfg.googleDataSource ? { name: cfg.googleDataSource } : (list.dataSources ?? []).find((d) => d.displayName === SUPPLEMENTAL_NAME && d.supplementalProductDataSource);
  if (!ds) {
    ds = await merchantCall<DataSource>(cat.connectionId, "POST", `datasources/v1/${accountPath}/dataSources`, {
      displayName: SUPPLEMENTAL_NAME,
      supplementalProductDataSource: { contentLanguage: cfg.languageCode ?? "en", feedLabel: cfg.feedLabel ?? "IN" },
    });
  }
  if (!ds.name) throw new MerchantApiError(500, "Google did not return a data source name");
  try {
    await linkToPrimaries(cat.connectionId, accountPath, ds.name);
  } catch (e) {
    if (e instanceof AuthError || e instanceof RateLimitError) throw e;
    // Remember the source, but do NOT mark it linked: every push retries linking and fails visibly until it works.
    await db.catalog.update({ where: { id: catalogId }, data: { config: { ...cfg, googleDataSource: ds.name, googleLinked: false } } });
    throw new MerchantApiError(
      502,
      `We could not attach the "${SUPPLEMENTAL_NAME}" data source to your main product feed (${e instanceof Error ? e.message : "unknown error"}). In Merchant Center open Products > Data sources, open your main Shopify feed, and add "${SUPPLEMENTAL_NAME}" as a supplemental source. Then press Retry.`,
    );
  }
  await db.catalog.update({ where: { id: catalogId }, data: { config: { ...cfg, googleDataSource: ds.name, googleLinked: true } } });
  return ds.name;
}

/** Parse a Shopify-fed offerId (e.g. shopify_IN_123_456) into numeric product/variant ids. */
export function parseOfferId(offerId: string): { productId?: string; variantId?: string } {
  const m = offerId.match(/(\d+)_(\d+)$/);
  if (m) return { productId: m[1], variantId: m[2] };
  return { productId: offerId.match(/^(\d+)$/)?.[1] };
}

/** Per-offer state kept in CatalogItemMap.externalItemId. */
export interface OfferState {
  l: string; // contentLanguage
  f: string; // feedLabel
  labels: Record<string, string>; // slot -> value currently pushed
}
export const encodeState = (s: OfferState) => JSON.stringify(s);
export function decodeState(raw: string | null | undefined): OfferState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as OfferState;
    return s && typeof s.l === "string" && typeof s.f === "string" ? { ...s, labels: s.labels ?? {} } : null;
  } catch {
    return null;
  }
}

interface MProduct {
  offerId?: string;
  contentLanguage?: string;
  feedLabel?: string;
}

/** Map existing Merchant Center products to Shopify products. Keeps pushed label state. */
export async function syncCatalogItemMap(catalogId: string): Promise<{ mapped: number; unmatched: number }> {
  const cat = await db.catalog.findUniqueOrThrow({ where: { id: catalogId }, include: { connection: true } });
  const cfg = readConfig(cat.config);
  const products = await db.product.findMany({
    where: { store: { orgId: cat.connection.orgId } },
    select: { id: true, shopifyId: true },
  });
  const tail = (g: string) => g.split("/").pop() ?? g;
  const byShopify = new Map(products.map((p) => [tail(p.shopifyId), p]));
  const existing = new Map((await db.catalogItemMap.findMany({ where: { catalogId } })).map((i) => [i.retailerId, i]));
  let mapped = 0;
  let unmatched = 0;
  let pageToken = "";
  const all: MProduct[] = [];
  do {
    const r = await merchantCall<{ products?: MProduct[]; nextPageToken?: string }>(
      cat.connectionId,
      "GET",
      `products/v1/accounts/${cat.externalId}/products?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
    );
    all.push(...(r.products ?? []));
    pageToken = r.nextPageToken ?? "";
  } while (pageToken);

  // One supplemental source serves one language + feed label. Use the configured pair, else the most common one.
  const tally = new Map<string, number>();
  for (const mp of all) {
    const k = `${mp.contentLanguage ?? "en"}~${mp.feedLabel ?? "IN"}`;
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0].split("~");
  const lang = cfg.languageCode ?? top?.[0] ?? "en";
  const feed = cfg.feedLabel ?? top?.[1] ?? "IN";
  if (!cfg.languageCode || !cfg.feedLabel) {
    const fresh = readConfig((await db.catalog.findUniqueOrThrow({ where: { id: catalogId }, select: { config: true } })).config);
    await db.catalog.update({ where: { id: catalogId }, data: { config: { ...fresh, languageCode: lang, feedLabel: feed } } });
  }
  {
    for (const mp of all) {
      if (!mp.offerId) continue;
      if ((mp.contentLanguage ?? lang) !== lang || (mp.feedLabel ?? feed) !== feed) {
        unmatched++; // other language/country: not labelled by this source
        continue;
      }
      const ids = parseOfferId(mp.offerId);
      const prod = ids.productId ? byShopify.get(ids.productId) : undefined;
      if (prod) mapped++;
      else unmatched++;
      const state = decodeState(existing.get(mp.offerId)?.externalItemId);
      const next: OfferState = {
        l: lang,
        f: feed,
        labels: state?.labels ?? {},
      };
      const data = { productId: prod?.id ?? null, variantExtId: ids.variantId ?? null, externalItemId: encodeState(next) };
      await db.catalogItemMap.upsert({
        where: { catalogId_retailerId: { catalogId, retailerId: mp.offerId } },
        create: { catalogId, retailerId: mp.offerId, ...data },
        update: data,
      });
    }
  }
  await db.catalog.update({ where: { id: catalogId }, data: { lastItemSyncAt: new Date() } });
  return { mapped, unmatched };
}

/** productInput resource id = base64url("contentLanguage~feedLabel~offerId"). */
export const productInputId = (lang: string, feed: string, offerId: string) =>
  Buffer.from(`${lang}~${feed}~${offerId}`).toString("base64url");

export async function insertLabels(connectionId: string, merchantId: string, dataSource: string, offerId: string, s: OfferState): Promise<void> {
  const attrs: Record<string, string> = {};
  for (const [slot, v] of Object.entries(s.labels)) attrs[`customLabel${slot.replace("custom_label_", "")}`] = v;
  await merchantCall(connectionId, "POST", `products/v1/accounts/${merchantId}/productInputs:insert?dataSource=${encodeURIComponent(dataSource)}`, {
    offerId,
    contentLanguage: s.l,
    feedLabel: s.f,
    productAttributes: attrs,
  });
}

export async function deleteLabels(connectionId: string, merchantId: string, dataSource: string, offerId: string, s: OfferState): Promise<void> {
  try {
    await merchantCall(
      connectionId,
      "DELETE",
      `products/v1/accounts/${merchantId}/productInputs/${productInputId(s.l, s.f, offerId)}?dataSource=${encodeURIComponent(dataSource)}`,
    );
  } catch (e) {
    if (e instanceof MerchantApiError && e.status === 404) return; // already gone: idempotent
    throw e;
  }
}
