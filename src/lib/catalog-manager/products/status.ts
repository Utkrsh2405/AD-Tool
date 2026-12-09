/** Catalog status derivation. Precisely documented in docs/CATALOG_STATUS.md. Pure: no database access. */
export type CatalogPlatform = "META" | "GOOGLE";
export type CatalogStatus = "ACTIVE" | "EXCLUDED" | "PARTIAL" | "DISAPPROVED";

export const STATUS_TABS: { id: "ALL" | CatalogStatus; label: string }[] = [
  { id: "ALL", label: "All" },
  { id: "ACTIVE", label: "Active" },
  { id: "EXCLUDED", label: "Excluded" },
  { id: "PARTIAL", label: "Partially excluded" },
  { id: "DISAPPROVED", label: "Disapproved" },
];

export interface StatusInput {
  /** Product is a member of the stop-loss system set. */
  inStoploss: boolean;
  /** Platforms the stop-loss set is pushed to. Empty = every platform. */
  stoplossPlatforms: CatalogPlatform[];
  /** ProductOverride EXCLUDE value: null = none, otherwise platforms (empty array = every platform). */
  excludeOverride: CatalogPlatform[] | null;
  /** Platforms this org has a catalog for. */
  catalogPlatforms: CatalogPlatform[];
  items: { platform: CatalogPlatform; platformStatus: string | null }[];
}

export function isRejected(s: string | null | undefined): boolean {
  return !!s && /^(reject|disapprov|declin|error)/i.test(s.trim());
}

function allPlatforms(i: StatusInput): CatalogPlatform[] {
  return i.catalogPlatforms.length ? i.catalogPlatforms : ["META", "GOOGLE"];
}

/** Platforms a product is excluded from (empty set = not excluded). */
export function excludedPlatforms(i: StatusInput): Set<CatalogPlatform> {
  const all = allPlatforms(i);
  const out = new Set<CatalogPlatform>();
  if (i.inStoploss) for (const p of i.stoplossPlatforms.length ? i.stoplossPlatforms : all) out.add(p);
  if (i.excludeOverride) for (const p of i.excludeOverride.length ? i.excludeOverride : all) out.add(p);
  return out;
}

/** Precedence: Excluded > Partially excluded > Disapproved > Active. Tabs are mutually exclusive, so counts add up to All. */
export function deriveStatus(i: StatusInput): CatalogStatus {
  const ex = excludedPlatforms(i);
  if (ex.size) return allPlatforms(i).every((p) => ex.has(p)) ? "EXCLUDED" : "PARTIAL";
  if (i.items.some((x) => isRejected(x.platformStatus))) return "DISAPPROVED";
  return "ACTIVE";
}

/** Pulls readable sentences out of whatever shape the platform returned. */
export function reasonTexts(raw: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") { if (v.trim()) out.push(v.trim()); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const t = o.message ?? o.description ?? o.title ?? o.reason ?? o.code;
      if (typeof t === "string" && t.trim()) out.push(t.trim());
    }
  };
  walk(raw);
  return [...new Set(out)].slice(0, 6);
}
