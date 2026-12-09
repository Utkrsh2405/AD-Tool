import { isOverrideField, type OverrideField } from "./fields";

/** The product as it is about to be pushed to an ad platform (store values, before overrides). */
export interface PushProduct {
  title: string;
  description?: string | null;
  price: number;
  imageUrl?: string | null;
  brand?: string | null;
  availability: "in stock" | "out of stock" | "preorder";
  gender?: string | null;
  ageGroup?: string | null;
  condition?: string | null;
  googleCategory?: string | null;
  customLabels: (string | null)[]; // length 5
}
export interface OverrideRow { field: string; value: unknown }
export interface ApplyResult { product: PushProduct; applied: OverrideField[]; excludedPlatforms: ("META" | "GOOGLE")[] | null }

const asStr = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/**
 * Applies ProductOverride rows to a product at push/feed time. Unknown fields and wrongly-typed values are ignored.
 * `excludedPlatforms`: null = not excluded; [] = excluded everywhere; otherwise only those platforms.
 * The PUSH owner calls this; it never touches Shopify.
 */
export function applyOverrides(product: PushProduct, overrides: OverrideRow[]): ApplyResult {
  const p: PushProduct = { ...product, customLabels: [...product.customLabels, null, null, null, null, null].slice(0, 5) };
  const applied: OverrideField[] = [];
  let excluded: ApplyResult["excludedPlatforms"] = null;
  for (const o of overrides) {
    if (!isOverrideField(o.field)) continue;
    const f = o.field;
    const s = asStr(o.value);
    switch (f) {
      case "TITLE": if (s) { p.title = s; applied.push(f); } break;
      case "DESCRIPTION": if (s) { p.description = s; applied.push(f); } break;
      case "PRICE_OVERRIDE": if (typeof o.value === "number" && Number.isFinite(o.value) && o.value > 0) { p.price = o.value; applied.push(f); } break;
      case "IMAGE_URL": if (s) { p.imageUrl = s; applied.push(f); } break;
      case "GENDER": if (s) { p.gender = s; applied.push(f); } break;
      case "AGE_GROUP": if (s) { p.ageGroup = s; applied.push(f); } break;
      case "CONDITION": if (s) { p.condition = s; applied.push(f); } break;
      case "BRAND": if (s) { p.brand = s; applied.push(f); } break;
      case "GOOGLE_CATEGORY": if (s) { p.googleCategory = s; applied.push(f); } break;
      case "AVAILABILITY": if (s === "in stock" || s === "out of stock" || s === "preorder") { p.availability = s; applied.push(f); } break;
      case "EXCLUDE": {
        const pl = (o.value as { platforms?: unknown } | null)?.platforms;
        if (Array.isArray(pl)) {
          const list = pl.filter((x): x is "META" | "GOOGLE" => x === "META" || x === "GOOGLE");
          excluded = list.length === 0 ? [] : excluded && excluded.length === 0 ? [] : [...new Set([...(excluded ?? []), ...list])];
          applied.push(f);
        }
        break;
      }
      default: {
        const m = /^CUSTOM_LABEL_([0-4])$/.exec(f);
        if (m && s) { p.customLabels[Number(m[1])] = s; applied.push(f); }
      }
    }
  }
  return { product: p, applied, excludedPlatforms: excluded };
}

/** True when the product should be left out of the given platform's push. */
export function isExcludedOn(r: ApplyResult, platform: "META" | "GOOGLE"): boolean {
  return r.excludedPlatforms !== null && (r.excludedPlatforms.length === 0 || r.excludedPlatforms.includes(platform));
}

// ---------- Bulk transforms ----------
export type Transform =
  | { kind: "set"; value: string | number }
  | { kind: "prefix"; value: string }
  | { kind: "suffix"; value: string }
  | { kind: "find_replace"; find: string; replace: string; ignoreCase?: boolean }
  | { kind: "percent"; value: number }; // price only: +10 or -10

/** Plain-text find (never a regex, so no ReDoS). Returns the new value, or null when nothing changes or it is invalid. */
export function applyTransform(current: string | number | null, t: Transform): string | number | null {
  switch (t.kind) {
    case "set": return t.value;
    case "prefix": return `${t.value}${current ?? ""}`;
    case "suffix": return `${current ?? ""}${t.value}`;
    case "find_replace": {
      if (!t.find || typeof current !== "string") return null;
      const hay = t.ignoreCase ? current.toLowerCase() : current;
      const needle = t.ignoreCase ? t.find.toLowerCase() : t.find;
      let out = "";
      let i = 0;
      for (;;) {
        const j = hay.indexOf(needle, i);
        if (j < 0) { out += current.slice(i); break; }
        out += current.slice(i, j) + t.replace;
        i = j + needle.length;
      }
      return out === current ? null : out;
    }
    case "percent": {
      if (typeof current !== "number") return null;
      return Math.round(current * (1 + t.value / 100) * 100) / 100;
    }
  }
}
