/**
 * Google Ads Studio contract. Plain JSON types; money in INR RUPEES (convert with toMicros at the wire).
 * No developer token is used (sunset 2026-09-09). Connector functions take a GoogleCtx / MerchantCtx.
 */
export interface GoogleCtx {
  /** Our Connection.id (Google). */
  connectionId: string;
  /** Google Ads customer id, digits only (no dashes). */
  customerId: string;
  loginCustomerId?: string;
}
export interface MerchantCtx { connectionId: string; merchantId: string }

// ---------- Keyword research / geo ----------
export type KeywordMatchType = "BROAD" | "PHRASE" | "EXACT";
export interface KeywordIdeasInput { seeds: string[]; url?: string; geoTargetIds?: string[]; languageId?: string; limit?: number }
export interface KeywordIdea {
  text: string;
  avgMonthlySearches?: number;
  competition: "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";
  /** INR rupees per click */
  lowBidInr?: number; highBidInr?: number;
}
export interface GeoSuggestion { id: string; name: string; canonicalName: string; type: "State" | "City" | "District" | "Country" | "Other"; reach?: number }

// ---------- Search campaign advanced spec ----------
export interface SearchKeyword { text: string; matchType: KeywordMatchType; finalUrl?: string; maxCpcInr?: number }
export interface RsaPin { text: string; position: 1 | 2 | 3 }
export interface RsaSpec {
  headlines: string[]; // 3-15, <=30 chars
  descriptions: string[]; // 2-4, <=90 chars
  pins?: { headlines?: RsaPin[]; descriptions?: RsaPin[] };
  path1?: string; path2?: string; // <=15 chars
  finalUrl?: string;
}
export interface SearchKeywordGroup { name: string; theme?: string; maxCpcInr?: number; keywords: SearchKeyword[]; rsa: RsaSpec }
export interface NegativeKeyword { text: string; matchType: KeywordMatchType }
export interface SitelinkAsset { text: string; description1?: string; description2?: string; finalUrl: string }
export interface StructuredSnippetAsset { header: string; values: string[] }
export interface CallAsset { countryCode: "IN"; phoneNumber: string }
export interface PriceAssetItem { header: string; description: string; priceInr: number; unit?: "PER_HOUR" | "PER_DAY" | "PER_WEEK" | "PER_MONTH" | "PER_YEAR" | "PER_NIGHT"; finalUrl: string }
export interface PromotionAsset { promotionTarget: string; discountPercent?: number; discountAmountInr?: number; promoCode?: string; startDate?: string; endDate?: string; finalUrl: string }
export interface SearchAssets {
  sitelinks?: SitelinkAsset[]; // 2-6
  callouts?: string[]; // <=25 chars each
  structuredSnippets?: StructuredSnippetAsset[];
  call?: CallAsset;
  prices?: PriceAssetItem[];
  promotions?: PromotionAsset[];
}
export interface AdScheduleWindow { day: "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY"; startHour: number; endHour: number; bidAdjustmentPct?: number }
/** -100..+900; -100 means do not show on that device. */
export interface DeviceBidAdjustments { mobilePct?: number; desktopPct?: number; tabletPct?: number }
export interface LocationTargeting {
  /** Geo constant ids, default ["2356"] (India). */
  includeIds: string[];
  excludeIds?: string[];
  radius?: { lat: number; lng: number; radiusKm: number }[];
  presence: "PRESENCE" | "PRESENCE_OR_INTEREST";
}
export interface SearchNetworkSettings { searchNetwork: boolean; searchPartners: boolean; displayNetwork: boolean }
export interface AudienceAttachment { userListId: string; mode: "OBSERVATION" | "TARGETING" }
export type SearchBidding =
  | { strategy: "MAXIMIZE_CONVERSIONS"; targetCpaInr?: number }
  | { strategy: "MAXIMIZE_CONVERSION_VALUE"; targetRoas?: number }
  | { strategy: "TARGET_CPA"; targetCpaInr: number }
  | { strategy: "TARGET_ROAS"; targetRoas: number }
  | { strategy: "MAXIMIZE_CLICKS"; maxCpcInr?: number }
  | { strategy: "MANUAL_CPC"; enhanced?: boolean };
export interface SearchCampaignAdvancedSpec {
  name: string;
  budgetDailyInr: number;
  bidding: SearchBidding;
  finalUrl: string;
  trackingTemplate?: string;
  finalUrlSuffix?: string;
  groups: SearchKeywordGroup[];
  negatives?: { campaign?: NegativeKeyword[]; sharedListIds?: string[] };
  assets?: SearchAssets;
  schedule?: AdScheduleWindow[];
  devices?: DeviceBidAdjustments;
  locations: LocationTargeting;
  /** Default ["1000","1023"] (English, Hindi). */
  languageIds: string[];
  network: SearchNetworkSettings;
  audiences?: AudienceAttachment[];
  /** YYYY-MM-DD, IST. */
  startDate?: string; endDate?: string;
}
export interface SearchPreviewResult {
  ok: boolean;
  /** validateOnly mutate outcome. */
  validation: { ok: boolean; errors: { path?: string; message: string }[] };
  /** Plain-English bullets describing exactly what would be created. */
  summary: string[];
  adStrengthHints: { groupName: string; strength: "POOR" | "AVERAGE" | "GOOD" | "EXCELLENT"; tips: string[] }[];
  /** Operation counts by type for the confirm dialog. */
  operations: { type: string; count: number }[];
  worstCaseDailyInr: number;
}

// ---------- Customer match / audiences ----------
export interface GoogleCreatedList { userListId: string; resourceName: string; name: string }
/** All hashed values are SHA-256 lowercase hex of normalised input. Phone normalised to E.164 (+91...) before hashing. */
export interface CustomerMatchHashedRow { hashedEmail?: string; hashedPhone?: string; hashedFirstName?: string; hashedLastName?: string; countryCode?: "IN"; postalCode?: string }
export interface CustomerMatchUploadResult { userListId: string; rowsSent: number; rowsInvalid: number; jobId?: string; message?: string }
export interface WebsiteVisitorsListInput { name: string; rule: { type: "URL_CONTAINS"; value: string } | { type: "EVENT"; eventName: string }; /** 1..540 */ membershipDays: number }
export interface GoogleUserListItem { userListId: string; name: string; kind: "CUSTOMER_MATCH" | "WEBSITE_VISITORS" | "CUSTOM_SEGMENT" | "OTHER"; sizeSearch?: number; sizeDisplay?: number; status: string; ready: boolean }
export interface SharedNegativeListInput { name: string; keywords: NegativeKeyword[] }
export interface SharedListResult { sharedSetId: string; name: string; keywordCount: number }

// ---------- Merchant API ----------
export interface EnsureDataSourceResult { dataSourceName: string; created: boolean; displayName: string }
export interface MerchantPushProduct {
  productId: string; offerId: string; title: string; description: string; link: string; imageLink: string;
  priceInr: number; salePriceInr?: number; availability: "in_stock" | "out_of_stock" | "preorder"; condition?: "new" | "refurbished" | "used";
  brand?: string; gtin?: string; mpn?: string; googleProductCategory?: string;
  /** Catalog Manager attribute overrides (omitted unless set). */
  gender?: string; ageGroup?: string;
  customLabels?: Partial<Record<"custom_label_0" | "custom_label_1" | "custom_label_2" | "custom_label_3" | "custom_label_4", string>>;
}
export interface MerchantPushResult { dataSourceName: string; inserted: number; failed: { offerId: string; message: string }[]; mode: "UPSERT" | "DELETE" }
export interface MerchantProductItem {
  offerId: string; name: string; title?: string; availability?: string; priceInr?: number;
  status: "APPROVED" | "PENDING" | "DISAPPROVED" | "UNKNOWN";
  issues: { code: string; description: string; severity: "ERROR" | "WARNING" | "INFO" }[];
}

// ---------- PMax / Shopping advanced ----------
export interface ListingGroupFilter {
  dimension: "BRAND" | "CATEGORY" | "PRODUCT_TYPE" | "CUSTOM_LABEL_0" | "CUSTOM_LABEL_1" | "CUSTOM_LABEL_2" | "CUSTOM_LABEL_3" | "CUSTOM_LABEL_4" | "ITEM_ID";
  value: string; include: boolean;
}
export interface PmaxAdvancedSpec {
  listingGroupFilters?: ListingGroupFilter[];
  /** Search themes (max 25) tell Google what your buyers search for. */
  searchThemes?: string[];
  audienceSignals?: { userListIds?: string[]; interests?: string[]; ageRanges?: string[]; genders?: ("MALE" | "FEMALE")[] };
  brandExclusions?: string[];
  finalUrlExpansion?: boolean;
  newCustomerBidding?: { onlyNewCustomers: boolean; valueInr?: number };
}
export interface ShoppingAdvancedSpec {
  listingGroupFilters?: ListingGroupFilter[];
  priority?: 0 | 1 | 2;
  enableLocal?: boolean;
  negatives?: NegativeKeyword[];
}

// ---------- Function signature interface (index.ts exports each as a top-level function) ----------
export interface GoogleStudioApi {
  generateKeywordIdeas(ctx: GoogleCtx, input: KeywordIdeasInput): Promise<KeywordIdea[]>;
  suggestGeoTargets(ctx: GoogleCtx, q: string): Promise<GeoSuggestion[]>;
  previewSearchCampaign(ctx: GoogleCtx, spec: SearchCampaignAdvancedSpec): Promise<SearchPreviewResult>;
  createUserList(ctx: GoogleCtx, input: { name: string; description?: string; membershipDays?: number }): Promise<GoogleCreatedList>;
  uploadCustomerMatch(ctx: GoogleCtx, userListId: string, rows: CustomerMatchHashedRow[]): Promise<CustomerMatchUploadResult>;
  createWebsiteVisitorsList(ctx: GoogleCtx, input: WebsiteVisitorsListInput): Promise<GoogleCreatedList>;
  listUserLists(ctx: GoogleCtx): Promise<GoogleUserListItem[]>;
  createSharedNegativeList(ctx: GoogleCtx, input: SharedNegativeListInput): Promise<SharedListResult>;
  ensureApiDataSource(ctx: MerchantCtx): Promise<EnsureDataSourceResult>;
  pushProductsByIds(ctx: MerchantCtx, products: MerchantPushProduct[], opts: { mode: "UPSERT" | "DELETE" }): Promise<MerchantPushResult>;
  listMerchantProducts(ctx: MerchantCtx, opts?: { limit?: number; pageToken?: string }): Promise<{ items: MerchantProductItem[]; next?: string }>;
}
