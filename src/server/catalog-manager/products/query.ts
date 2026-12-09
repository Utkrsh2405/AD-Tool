import { db } from "@/server/db";
import { deriveStatus, reasonTexts, STATUS_TABS, type CatalogPlatform, type CatalogStatus } from "@/lib/catalog-manager/products/status";
import { ensureDemoCatalogStatuses } from "../demo";
import type { ProductListResult, ProductQuery, ProductRow } from "./types";

const PLATFORMS: CatalogPlatform[] = ["META", "GOOGLE"];
const PAGE_SIZES = [25, 50, 100];

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseProductQuery(sp: SP): ProductQuery {
  const tab = one(sp.tab);
  const sort = one(sp.sort);
  const size = Number(one(sp.size));
  const page = Number(one(sp.page));
  return {
    tab: STATUS_TABS.some((t) => t.id === tab) ? (tab as ProductQuery["tab"]) : "ALL",
    q: (one(sp.q) ?? "").trim().slice(0, 100),
    availability: one(sp.avail) === "in" || one(sp.avail) === "out" ? (one(sp.avail) as "in" | "out") : "all",
    platform: one(sp.platform) === "META" || one(sp.platform) === "GOOGLE" ? (one(sp.platform) as CatalogPlatform) : "all",
    overridden: one(sp.edited) === "1",
    sort: (["name", "price", "added", "availability", "status"] as const).find((s) => s === sort) ?? "added",
    dir: one(sp.dir) === "asc" ? "asc" : "desc",
    page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1,
    size: PAGE_SIZES.includes(size) ? size : 25,
  };
}

const toNum = (d: { toString(): string } | number) => Number(d.toString());
const asExclude = (v: unknown): CatalogPlatform[] => {
  const pl = (v as { platforms?: unknown } | null)?.platforms;
  return Array.isArray(pl) ? pl.filter((x): x is CatalogPlatform => PLATFORMS.includes(x as CatalogPlatform)) : [];
};

/**
 * Status counts and rows come from the same derived list, so a tab's count always equals its row count.
 * Only products that are ACTIVE on Shopify are listed (draft and archived products never reach ads).
 */
export async function listProducts(orgId: string, q: ProductQuery, opts: { all?: boolean } = {}): Promise<ProductListResult> {
  await ensureDemoCatalogStatuses(orgId).catch(() => 0);
  const [catalogs, stoplossSet, overrideRows, products] = await Promise.all([
    db.catalog.findMany({ where: { connection: { orgId } }, select: { id: true, platform: true } }),
    db.productSet.findFirst({
      where: { orgId, isSystemStoploss: true },
      select: { members: { select: { productId: true } }, syncs: { select: { catalog: { select: { platform: true } } } } },
    }).catch(() => null),
    db.productOverride.findMany({ where: { orgId }, select: { productId: true, field: true, value: true } }),
    db.product.findMany({
      where: { store: { orgId }, status: "ACTIVE", ...(q.q ? { title: { contains: q.q, mode: "insensitive" as const } } : {}) },
      select: { id: true, title: true, minPrice: true, totalInventory: true, updatedAtShop: true },
    }),
  ]);
  const catalogIds = catalogs.map((c) => c.id);
  const catalogPlatforms = [...new Set(catalogs.map((c) => c.platform as CatalogPlatform))];
  const items = catalogIds.length
    ? await db.catalogItemMap.findMany({ where: { catalogId: { in: catalogIds }, productId: { not: null } }, select: { productId: true, platformStatus: true, catalog: { select: { platform: true } } } })
    : [];
  const stopIds = new Set((stoplossSet as { members?: { productId: string }[] } | null)?.members?.map((m) => m.productId) ?? []);
  const stopPlatforms = [...new Set(((stoplossSet as { syncs?: { catalog: { platform: string } }[] } | null)?.syncs ?? []).map((s) => s.catalog.platform as CatalogPlatform))];

  const ov = new Map<string, Map<string, unknown>>();
  for (const o of overrideRows) {
    const m = ov.get(o.productId) ?? new Map<string, unknown>();
    m.set(o.field, o.value);
    ov.set(o.productId, m);
  }
  const itemsBy = new Map<string, { platform: CatalogPlatform; platformStatus: string | null }[]>();
  for (const i of items) {
    if (!i.productId) continue;
    const a = itemsBy.get(i.productId) ?? [];
    a.push({ platform: i.catalog.platform as CatalogPlatform, platformStatus: i.platformStatus });
    itemsBy.set(i.productId, a);
  }

  const light = products.map((p) => {
    const o = ov.get(p.id);
    const status = deriveStatus({
      inStoploss: stopIds.has(p.id), stoplossPlatforms: stopPlatforms,
      excludeOverride: o?.has("EXCLUDE") ? asExclude(o.get("EXCLUDE")) : null,
      catalogPlatforms, items: itemsBy.get(p.id) ?? [],
    });
    const price = typeof o?.get("PRICE_OVERRIDE") === "number" ? (o?.get("PRICE_OVERRIDE") as number) : toNum(p.minPrice);
    const av = typeof o?.get("AVAILABILITY") === "string" ? (o?.get("AVAILABILITY") as string) : p.totalInventory > 0 ? "in stock" : "out of stock";
    const name = typeof o?.get("TITLE") === "string" ? (o?.get("TITLE") as string) : p.title;
    return { id: p.id, name, price, av, added: p.updatedAtShop.getTime(), status, edited: !!o && o.size > 0, plats: (itemsBy.get(p.id) ?? []).map((x) => x.platform) };
  });

  const availOk = (l: (typeof light)[number]) => q.availability === "all" || (q.availability === "in") === (l.av !== "out of stock");
  // Counts honour every filter except the status tab itself, so each tab's count equals its row count.
  const base = light.filter((l) => availOk(l) && (!q.overridden || l.edited) && (q.platform === "all" || l.plats.includes(q.platform)));
  const counts: ProductListResult["counts"] = { ALL: base.length, ACTIVE: 0, EXCLUDED: 0, PARTIAL: 0, DISAPPROVED: 0 };
  for (const l of base) counts[l.status]++;
  const filtered = base.filter((l) => q.tab === "ALL" || l.status === q.tab);
  const dir = q.dir === "asc" ? 1 : -1;
  const cmp: Record<ProductQuery["sort"], (a: (typeof light)[number], b: (typeof light)[number]) => number> = {
    name: (a, b) => a.name.localeCompare(b.name),
    price: (a, b) => a.price - b.price,
    added: (a, b) => a.added - b.added,
    availability: (a, b) => a.av.localeCompare(b.av),
    status: (a, b) => a.status.localeCompare(b.status),
  };
  filtered.sort((a, b) => dir * cmp[q.sort](a, b) || a.id.localeCompare(b.id));

  const pageIds = (opts.all ? filtered.slice(0, 5000) : filtered.slice((q.page - 1) * q.size, q.page * q.size)).map((l) => l.id);
  const rows = await hydrate(orgId, pageIds, new Map(light.map((l) => [l.id, l.status])), catalogPlatforms);
  return { rows, counts, total: filtered.length, hasCatalogs: catalogs.length > 0 };
}

async function hydrate(orgId: string, ids: string[], statusOf: Map<string, CatalogStatus>, _platforms: CatalogPlatform[]): Promise<ProductRow[]> {
  if (!ids.length) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 1000) chunks.push(ids.slice(i, i + 1000));
  const rows: ProductRow[] = [];
  for (const chunk of chunks) {
    const [prods, ovs, items] = await Promise.all([
      db.product.findMany({ where: { id: { in: chunk }, store: { orgId } }, select: { id: true, title: true, imageUrl: true, minPrice: true, totalInventory: true, updatedAtShop: true, variants: { select: { title: true }, take: 4 } } }),
      db.productOverride.findMany({ where: { orgId, productId: { in: chunk } }, select: { productId: true, field: true, value: true } }),
      db.catalogItemMap.findMany({ where: { productId: { in: chunk }, catalog: { connection: { orgId } } }, select: { productId: true, platformStatus: true, rejectionReasons: true, catalog: { select: { platform: true } } } }),
    ]);
    const byId = new Map(prods.map((p) => [p.id, p]));
    for (const id of chunk) {
      const p = byId.get(id);
      if (!p) continue;
      const o: Record<string, unknown> = {};
      for (const x of ovs) if (x.productId === id) o[x.field] = x.value;
      const storeAv = p.totalInventory > 0 ? "in stock" : "out of stock";
      const av = typeof o.AVAILABILITY === "string" ? (o.AVAILABILITY as ProductRow["availability"]) : storeAv;
      const plat = new Map<CatalogPlatform, { status: string; reasons: string[] }>();
      for (const it of items) {
        if (it.productId !== id) continue;
        const k = it.catalog.platform as CatalogPlatform;
        const cur = plat.get(k);
        const st = it.platformStatus ?? "PENDING";
        const worse = !cur || (/reject/i.test(st) && !/reject/i.test(cur.status));
        if (worse) plat.set(k, { status: st, reasons: reasonTexts(it.rejectionReasons) });
      }
      const vtitles = [...new Set(p.variants.map((v) => v.title).filter((t): t is string => !!t && t !== "Default Title"))];
      rows.push({
        id, name: typeof o.TITLE === "string" ? (o.TITLE as string) : p.title, storeTitle: p.title, imageUrl: (typeof o.IMAGE_URL === "string" ? (o.IMAGE_URL as string) : p.imageUrl) ?? null,
        status: statusOf.get(id) ?? "ACTIVE", addedAt: p.updatedAtShop.toISOString(), availability: av, storeAvailability: storeAv,
        price: typeof o.PRICE_OVERRIDE === "number" ? (o.PRICE_OVERRIDE as number) : toNum(p.minPrice), storePrice: toNum(p.minPrice),
        gender: typeof o.GENDER === "string" ? (o.GENDER as string) : null, variants: vtitles.join(", "),
        platforms: [...plat.entries()].map(([platform, v]) => ({ platform, ...v })), overrides: o,
      });
    }
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}
