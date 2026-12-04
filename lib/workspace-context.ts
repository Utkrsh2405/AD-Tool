import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { firstParam, type SearchParamRecord } from "@/lib/view-params";

export async function getWorkspaceMemberships(userId: string) {
  return prisma.membership.findMany({
    where: { userId },
    include: { workspace: { select: { id: true, name: true, currency: true, timezone: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export type WorkspaceMemberships = Awaited<ReturnType<typeof getWorkspaceMemberships>>;

/** Resolves the signed-in user and selected workspace for feature pages; sends visitors without a workspace to the overview. */
export async function requireWorkspaceContext(params: SearchParamRecord) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!session?.user || !userId) redirect("/");
  const memberships = await getWorkspaceMemberships(userId);
  if (memberships.length === 0) redirect("/");
  const selectedId = firstParam(params.workspace);
  const membership = memberships.find((item) => item.workspace.id === selectedId) ?? memberships[0];
  return { session, user: session.user, userId, memberships, membership, workspace: membership.workspace };
}

export function workspaceHref(path: string, workspaceId: string, extra: Record<string, string> = {}) {
  const query = new URLSearchParams({ workspace: workspaceId, ...extra });
  return `${path}?${query}`;
}

export function noticeRedirect(
  path: string,
  workspaceId: string,
  notice: { error?: string; success?: string },
): never {
  const extra: Record<string, string> = {};
  if (notice.error) extra.error = notice.error;
  if (notice.success) extra.success = notice.success;
  redirect(workspaceHref(path, workspaceId, extra));
}

export function formWorkspaceId(formData: FormData) {
  const workspaceId = formData.get("workspaceId");
  if (typeof workspaceId !== "string" || !workspaceId) redirect("/");
  return workspaceId;
}
