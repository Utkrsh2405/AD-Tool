/**
 * Applies Catalog Manager overrides to the exact payload objects the Meta and Google pushes already build.
 * Pure. With no overrides the input object is returned unchanged (same reference), so nothing regresses.
 * Overrides are applied at push time only and are never written back to Shopify.
 */
import type { CatalogPushProduct } from "@/lib/studio/meta-contract";
import type { MerchantPushProduct } from "@/lib/studio/google-contract";
import { applyOverrides, isExcludedOn, type OverrideRow, type PushProduct } from "./apply";
import type { OverrideField } from "./fields";
import type { ImageConfig } from "./image-config";

export interface Applied<T> { item: T; applied: OverrideField[]; excluded: boolean }

type Avail = PushProduct["availability"];
const NO_LABELS: (string | null)[] = [null, null, null, null, null];

/** Selling price override: the override becomes what the shopper pays; a higher compare-at stays as the regular price. */
export function resolvePrices(regular: number, sale: number | undefined, sell: number): { price: number; sale?: number } {
  if (sale !== undefined && sell < regular) return { price: regular, sale: sell };
  return { price: sell };
}

const LABEL_SLOTS = ["custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4"] as const;
type Labels = Partial<Record<(typeof LABEL_SLOTS)[number], string>>;
const toArr = (l?: Labels): (string | null)[] => LABEL_SLOTS.map((k) => l?.[k] ?? null);
const fromArr = (a: (string | null)[]): Labels | undefined => {
  const o: Labels = {};
  a.forEach((v, i) => { if (v) o[LABEL_SLOTS[i]] = v; });
  return Object.keys(o).length ? o : undefined;
};

export function overrideMetaItem(item: CatalogPushProduct, rows: OverrideRow[] | undefined): Applied<CatalogPushProduct> {
  if (!rows?.length) return { item, applied: [], excluded: false };
  const base: PushProduct = {
    title: item.title, description: item.description, price: item.salePrice ?? item.price, imageUrl: item.imageUrl,
    brand: item.brand ?? null, availability: item.availability, gender: item.gender ?? null, ageGroup: item.ageGroup ?? null,
    condition: item.condition ?? null, googleCategory: item.googleCategory ?? null, customLabels: toArr(item.customLabels),
  };
  const r = applyOverrides(base, rows);
  const p = r.product;
  const out: CatalogPushProduct = { ...item, title: p.title, description: p.description ?? item.description, imageUrl: p.imageUrl ?? item.imageUrl };
  if (r.applied.includes("PRICE_OVERRIDE")) {
    const pr = resolvePrices(item.price, item.salePrice, p.price);
    out.price = pr.price;
    if (pr.sale !== undefined) out.salePrice = pr.sale; else delete out.salePrice;
  }
  if (p.brand) out.brand = p.brand;
  out.availability = p.availability as CatalogPushProduct["availability"]; // Meta accepts "preorder" on the wire
  if (p.condition) out.condition = p.condition as CatalogPushProduct["condition"];
  if (p.gender) out.gender = p.gender;
  if (p.ageGroup) out.ageGroup = p.ageGroup;
  if (p.googleCategory) out.googleCategory = p.googleCategory;
  const labels = fromArr(p.customLabels);
  if (labels) out.customLabels = labels; else delete out.customLabels;
  return { item: out, applied: r.applied, excluded: isExcludedOn(r, "META") };
}

export function overrideMerchantProduct(p: MerchantPushProduct, rows: OverrideRow[] | undefined): Applied<MerchantPushProduct> {
  if (!rows?.length) return { item: p, applied: [], excluded: false };
  const avail: Record<MerchantPushProduct["availability"], Avail> = { in_stock: "in stock", out_of_stock: "out of stock", preorder: "preorder" };
  const back: Record<Avail, MerchantPushProduct["availability"]> = { "in stock": "in_stock", "out of stock": "out_of_stock", preorder: "preorder" };
  const base: PushProduct = {
    title: p.title, description: p.description, price: p.salePriceInr ?? p.priceInr, imageUrl: p.imageLink, brand: p.brand ?? null,
    availability: avail[p.availability], gender: p.gender ?? null, ageGroup: p.ageGroup ?? null, condition: p.condition ?? null,
    googleCategory: p.googleProductCategory ?? null, customLabels: toArr(p.customLabels) ?? NO_LABELS,
  };
  const r = applyOverrides(base, rows);
  const q = r.product;
  const out: MerchantPushProduct = { ...p, title: q.title, description: q.description ?? p.description, imageLink: q.imageUrl ?? p.imageLink, availability: back[q.availability] };
  if (r.applied.includes("PRICE_OVERRIDE")) {
    const pr = resolvePrices(p.priceInr, p.salePriceInr, q.price);
    out.priceInr = pr.price;
    if (pr.sale !== undefined) out.salePriceInr = pr.sale; else delete out.salePriceInr;
  }
  if (q.brand) out.brand = q.brand;
  if (q.condition) out.condition = q.condition as MerchantPushProduct["condition"];
  if (q.gender) out.gender = q.gender;
  if (q.ageGroup) out.ageGroup = q.ageGroup;
  if (q.googleCategory) out.googleProductCategory = q.googleCategory;
  const labels = fromArr(q.customLabels);
  if (labels) out.customLabels = labels; else delete out.customLabels;
  return { item: out, applied: r.applied, excluded: isExcludedOn(r, "GOOGLE") };
}

/** Product ids that carry an EXCLUDE override for the platform. Used by the set machinery (same guarded path as stop-loss). */
export function excludedProductIds(byProduct: Map<string, OverrideRow[]>, platform: "META" | "GOOGLE"): Set<string> {
  const out = new Set<string>();
  for (const [pid, rows] of byProduct) {
    const r = applyOverrides({ title: "x", price: 1, availability: "in stock", customLabels: [] }, rows.filter((x) => x.field === "EXCLUDE"));
    if (isExcludedOn(r, platform)) out.add(pid);
  }
  return out;
}

/**
 * The image resizer is not built. Neither Meta (items_batch) nor Merchant API has a per-item crop/zoom field,
 * so the original image link is sent and this explains it in plain English. Null when the default frame is used.
 */
export function imageLimitationNote(cfg: ImageConfig, anyImageChange = true): string | null {
  if (!anyImageChange) return null;
  const isDefault = cfg.mode === "fill" && cfg.width === 600 && cfg.height === 600;
  if (isDefault) return null;
  return `Picture size (${cfg.width} x ${cfg.height}, ${cfg.mode === "zoom" ? "zoom to fill" : "fit with background"}) is saved, but Meta and Google do not take crop settings per item yet, so your original pictures are sent as they are.`;
}
