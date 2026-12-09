import type { GoogleCtx, MerchantCtx } from "@/lib/studio/google-contract";
import { maxDailyBudgetInr } from "@/lib/campaigns/spec";
import { db } from "../db";
import { isDemoConnection } from "../demo/guard";
import { hasRole } from "../rbac";
import { requireOrgContext, type OrgContext } from "../session";
import type { StudioState } from "./types";

export interface GoogleResolved {
  org: OrgContext;
  state: StudioState;
  ctx?: GoogleCtx;
  merchant?: MerchantCtx;
}

/** Finds the org's Google Ads account (primary first). Never returns tokens. */
export async function resolveGoogle(): Promise<GoogleResolved> {
  const org = await requireOrgContext();
  const base = { canWrite: hasRole(org.role, "MARKETER"), maxDailyBudgetInr: maxDailyBudgetInr() };
  const acc = await db.adAccount.findFirst({
    where: { orgId: org.orgId, platform: "GOOGLE", isEnabled: true, isMcc: false, connection: { status: "ACTIVE" } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    include: { connection: { select: { id: true, config: true } } },
  });
  if (!acc) return { org, state: { connected: false, demo: false, ...base } };
  const demo = isDemoConnection(acc.connection);
  const cfg = (acc.connection.config ?? {}) as Record<string, unknown>;
  const customerId = acc.externalId.replace(/\D/g, "");
  const loginCustomerId = typeof cfg.loginCustomerId === "string" ? cfg.loginCustomerId.replace(/\D/g, "") : acc.parentMccId?.replace(/\D/g, "") || undefined;
  return {
    org,
    state: { connected: true, demo, accountName: acc.name, adAccountId: acc.id, merchantId: acc.merchantCenterId ?? undefined, ...base },
    ctx: { connectionId: acc.connectionId, customerId, loginCustomerId },
    merchant: acc.merchantCenterId ? { connectionId: acc.connectionId, merchantId: acc.merchantCenterId } : undefined,
  };
}

/** Turns any connector error into one plain-English sentence (no stack traces, no secrets). */
export function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/not implemented/i.test(m)) return "This Google feature is still being connected. Please try again later.";
  if (/401|unauthori[sz]ed|invalid_grant|reauth/i.test(m)) return "Google needs you to reconnect your account in Settings > Connections.";
  if (/403|permission|forbidden/i.test(m)) return "Your Google account does not have permission for this. Ask the account owner for standard access.";
  if (/429|quota|rate/i.test(m)) return "Google is busy right now. Wait a minute and try again.";
  if (/terms/i.test(m)) return "Google needs you to accept its customer data terms in Google Ads first.";
  return "Google could not complete this. " + m.replace(/\s+/g, " ").slice(0, 160);
}

export const NEED_EDITOR = "You need Marketer access to make changes here.";
export const NOT_CONNECTED = "Connect your Google Ads account first, or try the sample data.";
