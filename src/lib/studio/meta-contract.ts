/**
 * Meta Ads Studio contract. Plain JSON types only; money is INR RUPEES (convert with toMetaMinor at the wire).
 * Connector functions live in src/connectors/meta/studio/index.ts and all take a MetaCtx.
 * Demo connections (isDemoConnection) must be simulated by the SERVER layer, never reach these functions.
 */

export interface MetaCtx {
  /** Our Connection.id (Meta). Token is resolved inside the connector via getValidAccessToken. */
  connectionId: string;
  /** Platform ad account id, with or without the "act_" prefix. */
  adAccountId: string;
}

// ---------- Customer lists ----------
export type MetaCustomerSchemaKey = "EMAIL" | "PHONE" | "FN" | "LN" | "CT" | "ST" | "ZIP" | "COUNTRY" | "GEN" | "DOBY" | "DOBM" | "DOBD" | "EXTERN_ID" | "MADID";
/** One raw row typed by the user: values keyed by schema key. Never persisted by us. */
export type CustomerListRow = Partial<Record<MetaCustomerSchemaKey, string>>;
export interface HashedCustomerBatch {
  schema: MetaCustomerSchemaKey[];
  /** Each row aligned to schema; SHA-256 lowercase hex (EXTERN_ID/MADID unhashed). Empty string = missing. */
  data: string[][];
  rowsTotal: number;
  rowsInvalid: number;
  /** Plain-English reasons with counts, e.g. "12 rows had no valid phone or email". No PII. */
  invalidReasons: { reason: string; count: number }[];
}
export interface CreateCustomerListInput { name: string; description?: string }
export interface UploadCustomerListOptions { replace?: boolean; sessionId?: string; /** batch_seq of the first request in this call (1-based). */ startSeq?: number; /** True only on the final chunk of the upload: sets last_batch_flag on the final request. Default true. */ last?: boolean }
export interface UploadCustomerListResult {
  audienceExternalId: string;
  rowsSent: number;
  rowsInvalid: number;
  batches: number;
  sessionId: string;
  numReceived?: number;
  numInvalidEntries?: number;
  /** Set when Custom Audience Terms are not accepted (error 200/1870090): show friendly message. */
  termsNotAccepted?: boolean;
  /** Set when Meta rejected a request (not terms). Rows after the failure were not sent. */
  failed?: boolean;
  /** batch_seq to use for the next chunk of the same session. */
  nextSeq?: number;
  message?: string;
}
export interface RemoveFromAudienceResult { audienceExternalId: string; rowsRemoved: number; message?: string }

// ---------- Rule-based audiences ----------
export interface MetaWebsiteAudienceInput {
  name: string;
  pixelId: string;
  rule: { type: "ALL_VISITORS" } | { type: "URL_CONTAINS"; value: string } | { type: "EVENT"; eventName: string; urlContains?: string };
  /** Include people who did X but NOT Y (e.g. added to cart not purchased). */
  excludeEvent?: { eventName: string };
  retentionDays: number; // 1..180
}
export type MetaEngagementSource =
  | { type: "FACEBOOK_PAGE"; pageId: string; event: "ANYONE" | "POST_ENGAGED" | "MESSAGED" | "SAVED" }
  | { type: "INSTAGRAM"; instagramId: string; event: "ANYONE" | "POST_ENGAGED" | "MESSAGED" | "SAVED" | "FOLLOWERS" }
  | { type: "VIDEO"; videoIds: string[]; event: "3S" | "10S" | "25PCT" | "50PCT" | "75PCT" | "95PCT" }
  | { type: "LEAD_FORM"; formIds: string[]; event: "OPENED" | "SUBMITTED" | "OPENED_NOT_SUBMITTED" };
export interface MetaEngagementAudienceInput { name: string; source: MetaEngagementSource; retentionDays: number }
export interface MetaCatalogAudienceInput {
  name: string;
  catalogId: string;
  productSetId?: string;
  event: "VIEWED" | "ADDED_TO_CART" | "VIEWED_NOT_PURCHASED" | "ADDED_NOT_PURCHASED" | "PURCHASED";
  retentionDays: number;
}
export interface MetaLookalikeInput {
  name: string;
  /** Platform id of the seed (customer list / pixel / engagement audience). */
  originAudienceId: string;
  /** Percent sizes 1..10 (1 = most similar). One audience per ratio. */
  ratiosPct: number[];
  country: "IN";
  /** Tokens: {name} {pct}. Default "{name} - Lookalike {pct}%". */
  namePattern?: string;
}
export interface LookalikeSeedCheck { ok: boolean; seedSize?: number; minRequired: number; message: string }
export interface MetaCreatedAudience { externalId: string; name: string; status: string; sizeLower?: number; sizeUpper?: number }

export type MetaAudienceKind = "CUSTOMER_LIST" | "WEBSITE" | "ENGAGEMENT" | "CATALOG" | "LOOKALIKE" | "SAVED";
export interface MetaAudienceListItem {
  externalId: string; name: string; kind: MetaAudienceKind | "OTHER"; subtype?: string;
  sizeLower?: number; sizeUpper?: number;
  /** Delivery code: 200 = ready. */
  deliveryCode?: number; statusText: string; ready: boolean;
  createdTime?: string; retentionDays?: number;
}
export interface MetaAudienceStatus { externalId: string; ready: boolean; deliveryCode?: number; statusText: string; sizeLower?: number; sizeUpper?: number }

// ---------- Targeting search / reach ----------
export type TargetingSearchType = "interest" | "geo" | "language" | "behavior" | "demographic";
export interface TargetingOption { id: string; name: string; type: string; path?: string[]; audienceSize?: number; description?: string; geoType?: "country" | "region" | "city" | "zip"; countryCode?: string }
export interface SearchTargetingInput { type: TargetingSearchType; q: string; limit?: number }
/** Meta targeting spec subset (JSON). Writers build the raw targeting from MetaAdvancedAdSetSpec. */
export type MetaTargetingSpec = Record<string, unknown>;
export interface ReachEstimate { usersLower: number; usersUpper: number; ready: boolean; label: string; tier: "TOO_NARROW" | "IDEAL" | "BROAD" }
export interface SavedAudienceInput { name: string; targeting: MetaTargetingSpec }
export interface SavedAudienceItem { externalId: string; name: string; targeting: MetaTargetingSpec; sizeLower?: number; sizeUpper?: number }

// ---------- Catalog ----------
export interface CatalogPushProduct {
  /** Our Product.id */
  productId: string;
  retailerId: string;
  title: string; description: string; url: string; imageUrl: string;
  /** INR rupees */
  price: number; salePrice?: number;
  availability: "in stock" | "out of stock";
  condition?: "new" | "refurbished" | "used";
  brand?: string; category?: string;
  /** Catalog Manager attribute overrides (omitted unless set). */
  gender?: string; ageGroup?: string; googleCategory?: string;
  customLabels?: Partial<Record<"custom_label_0" | "custom_label_1" | "custom_label_2" | "custom_label_3" | "custom_label_4", string>>;
}
export interface PushItemsOptions { mode: "CREATE" | "UPDATE" | "DELETE"; allowUpsert?: boolean }
export interface PushItemsResult { handles: string[]; itemsSent: number; message?: string; /** True when Meta rejected a batch; itemsSent says how many went through first. */ failed?: boolean }
export interface BatchHandleStatus { handle: string; status: "IN_PROGRESS" | "FINISHED" | "FAILED" | "UNKNOWN"; processed?: number; errors?: number; errorSamples?: { retailerId?: string; message: string }[] }
export interface CatalogProductItem { retailerId: string; id: string; name?: string; availability?: string; price?: string; imageUrl?: string; reviewStatus?: string; issues?: string[] }
export interface ProductSetFilterInput { name: string; /** Meta filter JSON e.g. {"custom_label_0":{"eq":"bestseller"}} */ filter: Record<string, unknown>; productSetExternalId?: string }
export interface ProductSetResult { externalId: string; name: string; productCount?: number }
export interface CatalogDiagnostic { severity: "ERROR" | "WARNING" | "INFO"; title: string; description: string; affectedCount: number; howToFix: string }

// ---------- Advanced ad set options (carried in MetaCampaignSpec.advanced) ----------
export interface MetaPlacementList {
  facebook?: ("feed" | "video_feeds" | "marketplace" | "story" | "facebook_reels" | "search" | "right_hand_column" | "instream_video")[];
  instagram?: ("stream" | "story" | "reels" | "explore" | "explore_home" | "profile_feed" | "shop")[];
  audienceNetwork?: ("classic" | "rewarded_video")[];
  messenger?: ("story" | "inbox")[];
}
/** days: 0=Sunday. Minutes from midnight in IST, multiples of 60. */
export interface DaypartWindow { days: (0 | 1 | 2 | 3 | 4 | 5 | 6)[]; startMinute: number; endMinute: number }
export type MetaOptimizationGoal = "OFFSITE_CONVERSIONS" | "VALUE" | "LINK_CLICKS" | "LANDING_PAGE_VIEWS" | "REACH" | "IMPRESSIONS";
export type MetaConversionEvent = "PURCHASE" | "ADD_TO_CART" | "INITIATE_CHECKOUT" | "VIEW_CONTENT" | "LEAD" | "COMPLETE_REGISTRATION";
export interface MetaAdvancedAdSetSpec {
  placements?: MetaPlacementList;
  /** Ad schedule. Meta requires a lifetime budget for this. */
  schedule?: DaypartWindow[];
  attributionWindow?: { click: 1 | 7; view: 0 | 1 };
  optimizationGoal?: MetaOptimizationGoal;
  conversionEvent?: MetaConversionEvent;
  bid?: { strategy: "LOWEST_COST" | "COST_CAP" | "BID_CAP" | "ROAS_FLOOR"; capInr?: number; roasFloor?: number };
  includeAudienceIds?: string[];
  excludeAudienceIds?: string[];
  interests?: { id: string; name: string }[];
  behaviors?: { id: string; name: string }[];
  regions?: { key: string; name: string }[];
  cities?: { key: string; name: string; radiusKm?: number }[];
  languages?: { id: number; name: string }[];
  dynamicCreative?: boolean;
  advantagePlusAudience?: boolean;
  /** Reach campaigns only. */
  frequencyCap?: { maxImpressions: number; intervalDays: number };
  /** Appended as url_tags (utm_...). */
  urlTags?: string;
  specialAdCategories?: ("NONE" | "HOUSING" | "EMPLOYMENT" | "CREDIT" | "ISSUES_ELECTIONS_POLITICS")[];
}

// ---------- Function signature interface (index.ts exports each as a top-level function) ----------
export interface MetaStudioApi {
  hashCustomerList(rows: CustomerListRow[]): HashedCustomerBatch;
  createCustomerListAudience(ctx: MetaCtx, input: CreateCustomerListInput): Promise<MetaCreatedAudience>;
  uploadCustomerList(ctx: MetaCtx, audienceExternalId: string, rows: CustomerListRow[], opts?: UploadCustomerListOptions): Promise<UploadCustomerListResult>;
  removeFromAudience(ctx: MetaCtx, audienceExternalId: string, rows: CustomerListRow[]): Promise<RemoveFromAudienceResult>;
  createWebsiteAudience(ctx: MetaCtx, input: MetaWebsiteAudienceInput): Promise<MetaCreatedAudience>;
  createEngagementAudience(ctx: MetaCtx, input: MetaEngagementAudienceInput): Promise<MetaCreatedAudience>;
  createCatalogAudience(ctx: MetaCtx, input: MetaCatalogAudienceInput): Promise<MetaCreatedAudience>;
  validateLookalikeSeed(ctx: MetaCtx, originAudienceId: string): Promise<LookalikeSeedCheck>;
  createLookalike(ctx: MetaCtx, input: MetaLookalikeInput): Promise<MetaCreatedAudience[]>;
  listAudiences(ctx: MetaCtx): Promise<MetaAudienceListItem[]>;
  getAudienceStatus(ctx: MetaCtx, audienceExternalId: string): Promise<MetaAudienceStatus>;
  deleteAudience(ctx: MetaCtx, audienceExternalId: string): Promise<void>;
  searchTargeting(ctx: MetaCtx, input: SearchTargetingInput): Promise<TargetingOption[]>;
  estimateReach(ctx: MetaCtx, targeting: MetaTargetingSpec, optimizationGoal?: MetaOptimizationGoal): Promise<ReachEstimate>;
  createSavedAudience(ctx: MetaCtx, input: SavedAudienceInput): Promise<SavedAudienceItem>;
  listSavedAudiences(ctx: MetaCtx): Promise<SavedAudienceItem[]>;
  pushItemsByIds(ctx: MetaCtx, catalogId: string, products: CatalogPushProduct[], opts: PushItemsOptions): Promise<PushItemsResult>;
  pollBatchStatus(ctx: MetaCtx, catalogId: string, handles: string[]): Promise<BatchHandleStatus[]>;
  listCatalogProducts(ctx: MetaCtx, catalogId: string, opts?: { limit?: number; after?: string; q?: string }): Promise<{ items: CatalogProductItem[]; next?: string }>;
  createOrUpdateProductSet(ctx: MetaCtx, catalogId: string, input: ProductSetFilterInput): Promise<ProductSetResult>;
  catalogDiagnostics(ctx: MetaCtx, catalogId: string): Promise<CatalogDiagnostic[]>;
}
