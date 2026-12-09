/** Meta Ads Studio connector. Signatures come from meta-contract; implementations are split across sibling files. */
export * from "@/lib/studio/meta-contract";
export {
  hashCustomerList, createCustomerListAudience, uploadCustomerList, removeFromAudience, createWebsiteAudience, createEngagementAudience,
  createCatalogAudience, validateLookalikeSeed, createLookalike, listAudiences, getAudienceStatus, deleteAudience, searchTargeting,
  estimateReach, createSavedAudience, listSavedAudiences,
} from "./audiences";
export { pushItemsByIds, pollBatchStatus, listCatalogProducts, createOrUpdateProductSet, catalogDiagnostics, buildRetailerId } from "./catalog-push";
export { describeStudioError } from "./errors";
