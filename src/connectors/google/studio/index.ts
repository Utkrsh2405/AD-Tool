/** Google Ads Studio connector: real REST implementations. Signatures come from google-contract. */
import type { GoogleStudioApi } from "@/lib/studio/google-contract";
export * from "@/lib/studio/google-contract";
export {
  generateKeywordIdeas, suggestGeoTargets, previewSearchCampaign, createUserList, uploadCustomerMatch, startCustomerMatchJob, addCustomerMatchRows, runCustomerMatchJob,
  createWebsiteVisitorsList, listUserLists, createSharedNegativeList,
} from "./api";
export { ensureApiDataSource, pushProductsByIds, listMerchantProducts, toMerchantPushProduct, buildOfferId } from "../merchant-push";
export { buildAdvancedSearchOperations } from "./search-builder";
export * from "./helpers";
export { friendlyStudioError } from "./errors";

// Compile-time check that every contract function is exported with the right signature.
import * as impl from "./api";
import * as merch from "../merchant-push";
const _check: GoogleStudioApi = { ...impl, ...merch };
void _check;
