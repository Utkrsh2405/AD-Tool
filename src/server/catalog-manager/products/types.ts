import type { CatalogPlatform, CatalogStatus } from "@/lib/catalog-manager/products/status";

export interface PlatformStatusView { platform: CatalogPlatform; status: string; reasons: string[] }

export interface ProductRow {
  id: string;
  /** Effective title (override when set). */
  name: string;
  storeTitle: string;
  imageUrl: string | null;
  status: CatalogStatus;
  addedAt: string;
  availability: "in stock" | "out of stock" | "preorder";
  storeAvailability: "in stock" | "out of stock";
  price: number;
  storePrice: number;
  gender: string | null;
  variants: string;
  platforms: PlatformStatusView[];
  /** Active overrides by field name. */
  overrides: Record<string, unknown>;
}

export interface ProductQuery {
  tab: "ALL" | CatalogStatus;
  q: string;
  availability: "all" | "in" | "out";
  platform: "all" | CatalogPlatform;
  overridden: boolean;
  sort: "name" | "price" | "added" | "availability" | "status";
  dir: "asc" | "desc";
  page: number; // 1-based
  size: number;
}

export interface ProductListResult {
  rows: ProductRow[];
  counts: Record<"ALL" | CatalogStatus, number>;
  total: number;
  hasCatalogs: boolean;
}
