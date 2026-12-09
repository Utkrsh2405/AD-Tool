import type { GoogleUserListItem, KeywordMatchType, MerchantProductItem } from "@/lib/studio/google-contract";

export interface StudioState {
  connected: boolean;
  demo: boolean;
  accountName?: string;
  adAccountId?: string; // our AdAccount.id
  merchantId?: string;
  canWrite: boolean;
  maxDailyBudgetInr: number;
}
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface KeywordListView { id: string; name: string; kind: "GROUPS" | "NEGATIVES"; items: { text: string; matchType: KeywordMatchType }[]; externalId: string | null; simulated: boolean; updatedAt: string }
export interface AudienceView { id: string; name: string; kind: string; status: string; statusDetail: string | null; sizeEstimate: number | null; simulated: boolean; createdAt: string }
export interface PushRunView { id: string; status: string; mode: string; total: number; inserted: number; failed: { offerId: string; message: string }[]; simulated: boolean; createdAt: string }
export interface ProductRow { id: string; title: string; vendor: string | null; productType: string | null; price: number; inStock: boolean; hasImage: boolean; sku: string | null }
export interface MappedItem { productId: string; offerId: string; title: string; priceInr: number; availability: string; link: string; issues: string[] }
export interface OverviewData {
  state: StudioState;
  campaignsByType: { type: string; count: number; active: number; paused: number }[];
  merchant: { items: MerchantProductItem[]; approved: number; pending: number; disapproved: number; error?: string; simulated: boolean } | null;
  lists: GoogleUserListItem[];
  searchTerms: { term: string; clicks: number; spendInr: number; note: string; kind: "winner" | "waste" }[];
  drafts: { id: string; name: string; status: string }[];
}
