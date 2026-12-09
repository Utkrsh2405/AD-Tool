import type { Job } from "bullmq";
import type { SyncJobPayload, WebhookJobPayload } from "@/server/queues";

/**
 * CONTRACT every platform connector implements.
 *
 * src/connectors/<platform>/oauth.ts   -> exports `oauth: OAuthModule`
 *   (meta + google also export `refreshAccessToken(tokens: Tokens): Promise<RefreshResult>`)
 * src/connectors/<platform>/discover.ts -> exports `discover(connectionId: string): Promise<void>`
 *   Runs right after OAuth: seeds Store / AdAccount / Catalog rows and marks one primary.
 * worker/jobs/sync-<platform>.ts        -> exports `processSync(job: Job<SyncJobPayload>): Promise<void>`
 */
export interface OAuthModule {
  /** Full provider consent URL. `shop` is only passed for Shopify. */
  buildAuthUrl(args: { state: string; redirectUri: string; shop?: string }): string | Promise<string>;
  /** Verify provider response, exchange code, persist via upsertConnection(). */
  handleCallback(args: {
    params: URLSearchParams;
    redirectUri: string;
    orgId: string;
    userId: string;
    /** Shop domain captured at start (Shopify) — must match params.get("shop"). */
    shop?: string;
  }): Promise<{ connectionId: string }>;
}

export interface RefreshResult {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
}

export type SyncProcessor = (job: Job<SyncJobPayload>) => Promise<void>;
export type WebhookProcessor = (job: Job<WebhookJobPayload>) => Promise<void>;
