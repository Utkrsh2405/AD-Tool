"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { hasRole } from "@/server/rbac";
import { requireOrgContext } from "@/server/session";
import { clearDemoDataForOrg } from "./clear";
import { isDemoConnection } from "./guard";
import { loadDemoDataForOrg } from "./seed";
import { ensureProductInsightsForDemo } from "./generators-product";

function refresh() {
  revalidatePath("/", "layout");
}

export async function loadDemoData(opts: { force?: boolean } = {}): Promise<{ ok: boolean; message: string; needsConfirm?: boolean }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, message: "Only admins can load demo data." };
  const conns = await db.connection.findMany({ where: { orgId: ctx.orgId, platform: "SHOPIFY", status: "ACTIVE" }, select: { config: true } });
  if (!opts.force && conns.some((c) => !isDemoConnection(c))) {
    return { ok: false, needsConfirm: true, message: "You already have a real Shopify store connected. Demo data is added next to it, and your real data stays untouched. Continue?" };
  }
  const r = await loadDemoDataForOrg(ctx.orgId, ctx.userId);
  if (r.ok) await ensureProductInsightsForDemo(ctx.orgId).catch((e) => console.error("[demo] product insights failed", e instanceof Error ? e.message : e));
  refresh();
  return r;
}

export async function clearDemoData(): Promise<{ ok: boolean; message: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, message: "Only admins can remove demo data." };
  try {
    const { removed } = await clearDemoDataForOrg(ctx.orgId);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "demo.cleared", entity: "Organization", entityId: ctx.orgId });
    refresh();
    return { ok: true, message: removed ? "Demo data removed. Your real data was not touched." : "There was no demo data to remove." };
  } catch (e) {
    console.error("[demo] clear failed", e instanceof Error ? e.message : e);
    return { ok: false, message: "We could not remove the demo data. Please try again." };
  }
}
