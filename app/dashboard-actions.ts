"use server";

import { MembershipRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireWorkspaceRole } from "@/lib/authorization";
import { normalizeLayout } from "@/lib/dashboard-layout";
import { prisma } from "@/lib/prisma";

/** Saves the workspace's shared overview layout (widget order, width, visibility). */
export async function saveDashboardLayoutAction(workspaceId: string, layout: unknown) {
  await requireWorkspaceRole(workspaceId, MembershipRole.ANALYST);
  const value = { widgets: normalizeLayout(layout) };
  const existing = await prisma.dashboard.findFirst({ where: { workspaceId, isDefault: true }, select: { id: true } });
  if (existing) {
    await prisma.dashboard.update({ where: { id: existing.id }, data: { layout: value } });
  } else {
    await prisma.dashboard.create({ data: { workspaceId, name: "Overview", isDefault: true, layout: value } });
  }
  revalidatePath("/");
}
