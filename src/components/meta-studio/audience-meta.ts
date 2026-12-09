import type { AudienceStatus } from "@/server/meta-studio/types";

export const KIND_LABEL: Record<string, string> = {
  CUSTOMER_LIST: "Customer list", WEBSITE: "Website visitors", ENGAGEMENT: "Engaged people", CATALOG: "Catalog shoppers",
  LOOKALIKE: "Lookalike", SAVED: "Saved audience", OTHER: "Other",
};
export const KIND_HELP: Record<string, string> = {
  CUSTOMER_LIST: "People from a list of your customers",
  WEBSITE: "People who visited your website",
  ENGAGEMENT: "People who engaged with your page or videos",
  CATALOG: "People who looked at your products",
  LOOKALIKE: "People similar to your best customers",
  SAVED: "A saved set of targeting choices",
};
export const STATUS_LABEL: Record<AudienceStatus, string> = { READY: "Ready", BUILDING: "Building", TOO_SMALL: "Too small", NEEDS_TERMS: "Needs terms", FAILED: "Problem" };
export const STATUS_TONE: Record<AudienceStatus, "success" | "neutral" | "warning" | "danger"> = { READY: "success", BUILDING: "neutral", TOO_SMALL: "warning", NEEDS_TERMS: "warning", FAILED: "danger" };
