import { AuthError, GoogleApiError } from "../client";
import { MerchantApiError } from "../merchant";
import { friendlyGoogleError, UnsupportedError } from "../write-errors";
import { RateLimitError } from "@/lib/rate-limit";

/** Plain-English message for Studio failures. Never includes tokens. */
export function friendlyStudioError(e: unknown): string {
  if (e instanceof UnsupportedError) return e.message;
  const raw = e instanceof Error ? e.message : String(e);
  if (e instanceof MerchantApiError) {
    if (/register|GCP project|developer registration/i.test(raw)) return "Google needs a one-time Merchant Center registration for AdPilot. In Merchant Center open Settings > API access, register, then try again.";
    if (e.status === 403) return "Your Google account cannot change this Merchant Center account. Ask the account owner for Admin or Standard access.";
    if (e.status === 404) return "Merchant Center could not find that account or item.";
    return `Merchant Center said no: ${raw.slice(0, 300)}`;
  }
  if (/CUSTOMER_NOT_ALLOWLISTED|NOT_ALLOWLISTED_FOR_THIS_FEATURE/i.test(raw)) return "Google has not turned this feature on for your account yet (Customer Match needs some past activity or an eligibility check).";
  if (/CUSTOMER_NOT_ACCEPTED_CUSTOMER_DATA_TERMS/i.test(raw)) return "Accept Google's Customer Data Terms in Google Ads (Tools > Audience manager > Customer lists), then try again.";
  if (/DEVELOPER_TOKEN|ACCESS_LEVEL|EXPLORER|QUOTA_EXCEEDED|OPERATION_NOT_PERMITTED_FOR_CONTEXT/i.test(raw) && /explorer|access.?level|quota|daily/i.test(raw))
    return "Your Google Ads API access level (Explorer) has a daily limit that was reached, or does not allow this action. Try again tomorrow or apply for Basic access in Google Cloud.";
  if (/KEYWORD_PLAN|generateKeywordIdeas/i.test(raw) && e instanceof GoogleApiError && e.status === 403) return "Keyword ideas are not available for this Google Ads account yet. You can still type your keywords yourself.";
  if (e instanceof AuthError || e instanceof RateLimitError) return friendlyGoogleError(e).message;
  return friendlyGoogleError(e).message;
}

/** Runs fn; auth and rate-limit errors pass through (callers already handle them), everything else becomes a friendly UnsupportedError. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AuthError || e instanceof RateLimitError || e instanceof UnsupportedError) throw e;
    throw new UnsupportedError(friendlyStudioError(e));
  }
}
