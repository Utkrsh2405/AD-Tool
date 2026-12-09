import type { MetaAudienceKind, MetaOptimizationGoal, ReachEstimate, TargetingOption } from "@/lib/studio/meta-contract";

/** Result shape shared by every Meta Studio server action. Errors are plain English. */
export type Res<T = Record<string, never>> = { ok: true; data: T } | { ok: false; error: string };

export interface StudioAccount {
  /** Our AdAccount.id */
  id: string;
  externalId: string;
  name: string;
  connectionId: string;
  demo: boolean;
  pixelId: string | null;
  pageId: string | null;
}

export type AudienceStatus = "READY" | "BUILDING" | "TOO_SMALL" | "NEEDS_TERMS" | "FAILED";

export interface AudienceRow {
  key: string;
  defId?: string;
  externalId: string;
  name: string;
  kind: MetaAudienceKind | "OTHER";
  subtype?: string;
  sizeLower?: number;
  sizeUpper?: number;
  status: AudienceStatus;
  statusText: string;
  simulated: boolean;
  updatedAt: string | null;
  retentionDays?: number;
  sourceName?: string;
}

export interface SavedAudienceForm {
  ageMin: number;
  ageMax: number;
  genders: "all" | "male" | "female";
  regions: { key: string; name: string }[];
  cities: { key: string; name: string; radiusKm?: number }[];
  interests: { id: string; name: string }[];
  behaviors: { id: string; name: string }[];
  languages: { id: number; name: string }[];
}

export interface SavedAudienceRow { key: string; defId?: string; externalId: string; name: string; form: SavedAudienceForm | null; sizeLower?: number; sizeUpper?: number; simulated: boolean }

export interface SegmentFilters {
  repeatBuyers?: boolean;
  minSpentInr?: number;
  payment?: "ANY" | "COD" | "PREPAID";
  states?: string[];
  lastOrderDays?: number;
}

export interface CatalogView { id: string; externalId: string; name: string; isPrimary: boolean; lastSyncAt: string | null; simulated: boolean }
export interface PushRunView {
  id: string; status: string; mode: string; catalogName: string | null; total: number; sent: number; failed: number;
  simulated: boolean; createdAt: string; errors: { retailerId?: string; message: string }[];
}
export interface PushPreviewItem { productId: string; retailerId: string; title: string; priceInr: number; availability: string; imageUrl: string; url: string; warnings: string[] }

export interface ProductPickRow { id: string; title: string; priceInr: number; inStock: boolean; imageUrl: string | null; tags: string[]; type: string | null }

export type { MetaOptimizationGoal, ReachEstimate, TargetingOption };
