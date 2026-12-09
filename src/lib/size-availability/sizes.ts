/** Pure size parsing and core-size flagging. No DB. */
export const DEFAULT_CORE_SIZES = ["S", "M", "L", "XL"];
export const MOSTLY_OUT_BELOW = 0.5;

const ALPHA = new Set(["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "2XL", "3XL", "4XL", "FREE SIZE"]);

export function normalizeSize(raw: string): string | null {
  const t = raw.trim().toUpperCase().replace(/\s+/g, " ");
  if (!t) return null;
  if (t === "SMALL") return "S";
  if (t === "MEDIUM") return "M";
  if (t === "LARGE") return "L";
  if (t === "EXTRA LARGE") return "XL";
  if (t === "FREE" || t === "OS") return "FREE SIZE";
  if (ALPHA.has(t)) return t;
  if (/^\d{1,2}(\.5)?$/.test(t)) return t; // shoe or waist numbers
  const num = t.match(/^(?:UK|IN|EU|US)\s?(\d{1,2}(?:\.5)?)$/);
  if (num) return num[1];
  return null;
}

/** Finds the size inside a variant title such as "M", "Red / M", "M - Black". Null when none is recognisable. */
export function sizeFromVariantTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  for (const seg of title.split(/\s*[\/|,]\s*|\s+-\s+/)) {
    const s = normalizeSize(seg);
    if (s) return s;
  }
  return null;
}

/** Core sizes: a list like "S, M, L, XL" or numeric ranges like "7-10". */
export function parseCoreSizes(input: string | string[] | undefined): string[] {
  const list = Array.isArray(input) ? input : (input ?? "").split(/[,\n]/);
  const out = new Set<string>();
  for (const item of list) {
    const t = item.trim();
    const range = t.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (range) {
      const a = Number(range[1]), b = Number(range[2]);
      if (a <= b && b - a <= 30) for (let i = a; i <= b; i++) out.add(String(i));
      continue;
    }
    const n = normalizeSize(t);
    if (n) out.add(n);
  }
  return out.size ? [...out] : [...DEFAULT_CORE_SIZES];
}

export interface SizeStock { size: string; available: number; total: number }
export interface SizeVerdict {
  sizesTotal: number;
  sizesInStock: number;
  shareInStock: number | null;
  coreTotal: number;
  coreInStock: number;
  coreShare: number | null;
  missingCore: string[];
  flagged: boolean;
}

export function evaluateSizes(sizes: SizeStock[], core: string[], advertised: boolean): SizeVerdict {
  const inStock = sizes.filter((s) => s.available > 0);
  const coreSet = new Set(core);
  const coreRows = sizes.filter((s) => coreSet.has(s.size));
  const coreIn = coreRows.filter((s) => s.available > 0);
  const coreShare = coreRows.length ? coreIn.length / coreRows.length : null;
  return {
    sizesTotal: sizes.length,
    sizesInStock: inStock.length,
    shareInStock: sizes.length ? inStock.length / sizes.length : null,
    coreTotal: coreRows.length,
    coreInStock: coreIn.length,
    coreShare,
    missingCore: coreRows.filter((s) => s.available <= 0).map((s) => s.size),
    flagged: advertised && coreShare !== null && coreShare < MOSTLY_OUT_BELOW,
  };
}

/** Collapses variants (size x colour) into per-size availability. */
export function aggregateVariants(variants: { title: string | null; inventoryQty: number }[]): SizeStock[] {
  const m = new Map<string, SizeStock>();
  for (const v of variants) {
    const size = sizeFromVariantTitle(v.title);
    if (!size) continue;
    const cur = m.get(size) ?? { size, available: 0, total: 0 };
    cur.total += 1;
    if (v.inventoryQty > 0) cur.available += 1;
    m.set(size, cur);
  }
  return [...m.values()];
}
