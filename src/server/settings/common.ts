import type { Role } from "@prisma/client";
import { requireOrgContext, type OrgContext } from "@/server/session";
import { validateMetricKey as formulaValidateKey } from "@/lib/formula/index";
import { hasRole } from "@/server/rbac";

export type ActionResult<T = object> = ({ ok: true; message: string } & T) | { ok: false; message: string };

export function fail(message: string): { ok: false; message: string } {
  return { ok: false, message };
}

/** Returns the org context if the user has at least `min` role, else null. */
export async function guard(min: Role): Promise<OrgContext | null> {
  const ctx = await requireOrgContext();
  return hasRole(ctx.role, min) ? ctx : null;
}

export const NO_PERMISSION = "You don't have permission to do this. Ask an admin.";

/** Delegates to the formula library so reserved words / forbidden names are rejected at save time. */
export function validateMetricKey(key: string, reservedKeys: string[] = []): string | null {
  return formulaValidateKey(key, reservedKeys);
}
