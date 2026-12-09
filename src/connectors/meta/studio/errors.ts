import { AuthError, MetaApiError } from "../client";
import { MetaFriendlyError } from "../write";
import { RateLimitError } from "@/lib/rate-limit";

export type StudioErrorKind = "TERMS" | "FLAGGED" | "PERMISSION" | "SEED_TOO_SMALL" | "AUTH" | "RATE" | "OTHER";
export interface StudioError { kind: StudioErrorKind; message: string; fix: string; details?: string }

const clean = (s: string) => s.replace(/(access_token|appsecret_proof)=[^&\s]+/gi, "$1=***").slice(0, 400);

/** Maps any Meta failure to plain English with the fix. Never includes request payloads (no PII). */
export function describeStudioError(e: unknown): StudioError {
  const msg = e instanceof Error ? e.message : String(e);
  const code = e instanceof MetaApiError ? e.code : undefined;
  const sub = e instanceof MetaApiError ? e.subcode : undefined;
  const details = clean(msg);
  if (e instanceof AuthError) return { kind: "AUTH", message: "Your Meta connection has expired.", fix: "Reconnect Meta in Settings, then try again.", details };
  if (e instanceof RateLimitError) return { kind: "RATE", message: "Meta is asking us to slow down.", fix: "Wait a few minutes and try again.", details };
  if (sub === 1870090 || /terms of service|custom audience terms/i.test(msg))
    return { kind: "TERMS", message: "Meta needs you to accept its Custom Audience Terms before we can upload customer lists.", fix: "Open Meta Ads Manager > Audiences, create any customer-list audience once and accept the terms (one time only), then retry here.", details };
  if (/\b471\b/.test(msg) || /operation_status.*471|flagged/i.test(msg))
    return { kind: "FLAGGED", message: "Meta flagged this audience and will not use it for ads.", fix: "Audiences that suggest health or financial status are restricted. Use a broader list (for example all buyers) and try again.", details };
  if (/too small|minimum.*(size|source)|at least 100|source audience/i.test(msg))
    return { kind: "SEED_TOO_SMALL", message: "This list is too small for Meta to build a Lookalike from.", fix: "Use a list with at least 100 people Meta can match (1,000 or more works best).", details };
  if (code === 200 || code === 10 || code === 294 || code === 3)
    return { kind: "PERMISSION", message: "Your Meta connection is missing a permission needed for this.", fix: "Reconnect Meta in Settings and approve all the requested permissions (ads_management is required).", details };
  return { kind: "OTHER", message: "Meta could not complete this step.", fix: "Check the details below and try again; if it keeps failing, contact support.", details };
}
export function toFriendly(e: unknown): MetaFriendlyError {
  if (e instanceof MetaFriendlyError) return e;
  const d = describeStudioError(e);
  return new MetaFriendlyError(`${d.message} ${d.fix}`, d.details);
}
