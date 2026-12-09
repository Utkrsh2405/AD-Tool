"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { isDemoConnectionId } from "@/server/demo/guard";
import { enqueueSync } from "@/server/queues";

export async function resyncNow(fd: FormData) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) throw new Error("You do not have permission to do this");
  const id = String(fd.get("connectionId") ?? "");
  const conn = await db.connection.findFirst({ where: { id, orgId: ctx.orgId }, select: { id: true, platform: true } });
  if (!conn) throw new Error("Connection not found");
  if (await isDemoConnectionId(conn.id)) {
    await db.syncRun.create({ data: { orgId: ctx.orgId, platform: conn.platform, connectionId: conn.id, kind: "INTRADAY", status: "SUCCESS", progressPct: 100, startedAt: new Date(), finishedAt: new Date(), error: null } });
    revalidatePath("/settings/connections");
    return;
  }
  const run = await db.syncRun.create({
    data: { orgId: ctx.orgId, platform: conn.platform, connectionId: conn.id, kind: "INTRADAY", status: "QUEUED" },
  });
  await enqueueSync(conn.platform, { connectionId: conn.id, orgId: ctx.orgId, kind: "INTRADAY", syncRunId: run.id });
  revalidatePath("/settings/connections");
}

export async function disconnect(fd: FormData) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) throw new Error("Only admins can disconnect an account");
  const id = String(fd.get("connectionId") ?? "");
  // deleteMany scopes by org so another workspace's connection can never be removed
  await db.connection.deleteMany({ where: { id, orgId: ctx.orgId } });
  revalidatePath("/settings/connections");
  revalidatePath("/onboarding");
  revalidatePath("/overview");
}

/** Exactly one primary ad account per org + platform. */
export async function setPrimaryAdAccount(fd: FormData) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) throw new Error("Only admins can change this");
  const id = String(fd.get("adAccountId") ?? "");
  const acc = await db.adAccount.findFirst({ where: { id, orgId: ctx.orgId }, select: { id: true, platform: true } });
  if (!acc) throw new Error("Ad account not found");
  await db.$transaction([
    db.adAccount.updateMany({ where: { orgId: ctx.orgId, platform: acc.platform }, data: { isPrimary: false } }),
    db.adAccount.update({ where: { id: acc.id }, data: { isPrimary: true } }),
  ]);
  revalidatePath("/onboarding");
}

export async function saveOrgSettings(fd: FormData) {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) throw new Error("Only admins can change this");
  // Unchecked checkboxes are absent from FormData, so presence means "on".
  const gst = fd.get("gst") === "on";
  const indianNumbering = fd.get("indianNumbering") === "on";
  await db.organization.update({
    where: { id: ctx.orgId },
    data: { gstRatePct: gst ? 18 : 0, indianNumbering },
  });
  revalidatePath("/onboarding");
  revalidatePath("/overview");
}

export async function finishOnboarding() {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) throw new Error("Only admins can finish setup");
  await db.organization.update({ where: { id: ctx.orgId }, data: { onboardingDone: true } });
  revalidatePath("/onboarding");
  revalidatePath("/overview");
}
