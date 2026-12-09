import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { auth } from "./auth";
import { db } from "./db";

export interface OrgContext {
  userId: string;
  orgId: string;
  role: Role;
}

/** First-run: create a workspace with India-friendly defaults (INR, IST, sane hygiene rules). */
export async function bootstrapOrg(userId: string, email: string) {
  const name = email.split("@")[0] ?? "My brand";
  const slug = `${name.replace(/[^a-z0-9]/gi, "").toLowerCase() || "brand"}-${userId.slice(-5)}`;
  return db.organization.create({
    data: {
      name,
      slug,
      memberships: { create: { userId, role: "OWNER" } },
      exclusionRules: {
        create: [
          { name: "Test orders", field: "IS_TEST", op: "IS_TRUE", isSystemDefault: true },
          { name: "Draft orders", field: "IS_DRAFT", op: "IS_TRUE", isSystemDefault: true },
          { name: "Cancelled orders", field: "IS_CANCELLED", op: "IS_TRUE", isSystemDefault: true },
        ],
      },
      categoryRules: {
        create: [
          { pattern: "brand|awareness|reach|video views|traffic to ig", isRegex: true, category: "BRANDING", priority: 10 },
          { pattern: "retention|crm|existing|repeat|winback", isRegex: true, category: "RETENTION", priority: 20 },
          { pattern: ".*", isRegex: true, category: "PERFORMANCE", priority: 999 },
        ],
      },
    },
  });
}

/** Null when signed out. Creates the workspace on first call. */
export async function getOrgContext(): Promise<OrgContext | null> {
  const session = await auth();
  const user = session?.user as { id?: string; email?: string | null } | undefined;
  if (!user?.id) return null;
  let m = await db.membership.findFirst({ where: { userId: user.id }, orderBy: { id: "asc" } });
  if (!m) {
    const org = await bootstrapOrg(user.id, user.email ?? "brand");
    m = await db.membership.findFirstOrThrow({ where: { orgId: org.id, userId: user.id } });
  }
  return { userId: user.id, orgId: m.orgId, role: m.role };
}

/** For pages / server actions: redirects to /login when signed out. */
export async function requireOrgContext(): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) redirect("/login");
  return ctx;
}

/** Returns the user's first membership, creating a workspace (OWNER) if they have none. */
export async function ensureOrgForUser(userId: string, email: string) {
  let m = await db.membership.findFirst({ where: { userId }, orderBy: { id: "asc" } });
  if (!m) {
    const org = await bootstrapOrg(userId, email);
    m = await db.membership.findFirstOrThrow({ where: { orgId: org.id, userId } });
  }
  return m;
}
