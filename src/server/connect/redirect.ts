import { redirectUrisFor } from "@/lib/app-url";

/** The one function both /api/connect/<p>/start and /callback use, so the two redirect URIs can never differ. */
export function connectRedirectUri(origin: string, slug: string): string {
  return `${redirectUrisFor(origin).origin}/api/connect/${slug}/callback`;
}
