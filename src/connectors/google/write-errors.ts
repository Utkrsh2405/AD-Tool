import { AuthError, GoogleApiError } from "./client";
import { RateLimitError } from "@/lib/rate-limit";

/** Thrown when an operation cannot be done through the API; message is user-friendly. */
export class UnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedError";
  }
}

/** Friendly message for the UI. Never includes tokens; details are trimmed. */
export function friendlyGoogleError(e: unknown): { message: string; details?: string } {
  if (e instanceof UnsupportedError) return { message: e.message };
  if (e instanceof AuthError) return { message: "Google needs you to reconnect your account. Go to Settings > Connections and reconnect Google." };
  if (e instanceof RateLimitError) return { message: "Google is busy right now. Please try again in a minute." };
  const raw = e instanceof Error ? e.message : String(e);
  const details = raw.replace(/Bearer\s+\S+/gi, "[redacted]").slice(0, 600);
  let message = "Google did not accept this change. Nothing was created.";
  if (/DUPLICATE_CAMPAIGN_NAME|DUPLICATE_NAME/i.test(raw)) message = "A campaign with this name already exists in Google Ads. Pick a different name.";
  else if (/NOT_WHITELISTED|DEVELOPER_TOKEN|USER_PERMISSION_DENIED/i.test(raw)) message = "Your Google Ads connection does not have permission to make changes on this account.";
  else if (/MERCHANT|SHOPPING_SETTING|CUSTOMER_NOT_ASSOCIATED/i.test(raw)) message = "This Google Ads account is not linked to that Merchant Center account.";
  else if (/ASSET|IMAGE|TOO_SHORT|TOO_LONG|TOO_MANY|TOO_FEW/i.test(raw)) message = "Google rejected some ad text or images (length, count or size). Check the headlines, descriptions and images.";
  else if (/BUDGET/i.test(raw)) message = "Google rejected the budget amount.";
  else if (/BIDDING|ROAS|CPA/i.test(raw)) message = "Google rejected the bidding setup. Check target ROAS / CPA and conversion tracking.";
  else if (e instanceof GoogleApiError && e.status >= 500) message = "Google had a temporary problem. Please try again shortly.";
  return { message, details };
}
