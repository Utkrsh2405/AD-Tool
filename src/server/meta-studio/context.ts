import type { Role } from "@prisma/client";
import type { MetaCtx } from "@/lib/studio/meta-contract";
import { db } from "./db";
import { hasRole } from "../rbac";
import { requireOrgContext, type OrgContext } from "../session";
import { isDemoConnection } from "../demo/guard";
import { friendlyMetaError } from "./format-error";
import type { Res, StudioAccount } from "./types";

/** Meta ad accounts for this workspace (primary first). Never returns tokens. */
export async function loadStudioAccounts(orgId: string): Promise<StudioAccount[]> {
  const rows = await db.adAccount.findMany({
    where: { orgId, platform: "META", isEnabled: true, connection: { status: { in: ["ACTIVE", "NEEDS_REAUTH"] } } },
    include: { connection: { select: { id: true, config: true } } },
    orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
  });
  return rows.map((a) => ({
    id: a.id, externalId: a.externalId, name: a.name, connectionId: a.connection.id,
    demo: isDemoConnection(a.connection), pixelId: a.pixelId, pageId: a.pageId,
  }));
}

export type Guard = { ok: true; org: OrgContext; acct: StudioAccount; ctx: MetaCtx } | { ok: false; error: string };

/** Resolves the account for an action. Reads need any member; writes need `min` (default Marketer). */
export async function guard(accountId: string | undefined, min: Role | null = "MARKETER"): Promise<Guard> {
  const org = await requireOrgContext();
  if (min && !hasRole(org.role, min)) {
    return { ok: false, error: min === "ADMIN" ? "Only an admin can do this." : "You need Marketer access to make changes. Ask an admin to upgrade your role." };
  }
  const accts = await loadStudioAccounts(org.orgId);
  const acct = accountId ? accts.find((a) => a.id === accountId) : accts[0];
  if (!acct) return { ok: false, error: "Connect a Meta ad account first." };
  return { ok: true, org, acct, ctx: { connectionId: acct.connectionId, adAccountId: acct.externalId } };
}

/** Runs a connector call and turns thrown errors into friendly text. */
export async function attempt<T>(fn: () => Promise<T> | T): Promise<Res<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, error: friendlyMetaError(e) };
  }
}

export const ok = <T,>(data: T): Res<T> => ({ ok: true, data });
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
